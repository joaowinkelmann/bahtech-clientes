import { Elysia, t } from 'elysia';
import QRCode from 'qrcode';
import { clientIp } from '../../Shared/Interfaces/Http';
import type { Actor } from '../Domain/Role';
import { operation } from '../../Shared/Interfaces/OpenApi';
import type { Container } from '../../container';
import { actorCan, permissionsOf, ROLE_LABEL } from '../Domain/Role';
import { authPlugin, SESSION_COOKIE } from './AuthPlugin';

/** Janela fixa por IP, complementa o bloqueio por usuário do AuthService. */
class IpLimiter {
  private hits = new Map<string, { n: number; reset: number }>();
  constructor(private max = 10, private windowMs = 60_000) {}
  allow(ip: string): boolean {
    const now = Date.now();
    const h = this.hits.get(ip);
    if (!h || h.reset < now) {
      if (this.hits.size > 10_000) this.hits.clear();
      this.hits.set(ip, { n: 1, reset: now + this.windowMs });
      return true;
    }
    return ++h.n <= this.max;
  }
}

/** O que a tela recebe ao entrar e em /me. */
const sessionView = async (c: Container, actor: Actor) => ({
  actor,
  roleLabel: ROLE_LABEL[actor.role],
  permissions: permissionsOf(actor.role).filter((permission) => actorCan(actor, permission)),
  plan: actor.plan ?? 'FREE',
  flags: await c.flags.evaluate(actor),
  avatar: await c.avatars.urlOf(actor.id, c.config.basePath),
  email: await c.users.emailOf(actor.id),
});

export const authRoutes = (c: Container, ipLimiter = new IpLimiter(Number(process.env.LOGIN_RATE_LIMIT ?? 10))) =>
  new Elysia({ prefix: '/api/auth' })
    .use(authPlugin(c))
    .derive(({ jwt, cookie }) => ({
      startSession: async (actor: Actor, issueToken?: boolean) => {
        const token = await jwt.sign({ sub: actor.id, role: actor.role });
        cookie[SESSION_COOKIE].set({
          value: token,
          httpOnly: true,
          sameSite: 'strict',
          secure: c.config.isProd,
          path: c.config.basePath || '/',
          maxAge: c.config.jwtTtlMinutes * 60,
        });
        return { ...(await sessionView(c, actor)), token: issueToken ? token : undefined };
      },
    }))
    .post(
      '/login',
      async ({ body, jwt, server, request, set, startSession }) => {
        const ip = clientIp(c, request, server);
        if (!ipLimiter.allow(ip ?? 'unknown')) {
          set.status = 429;
          return { error: 'Muitas tentativas. Aguarde um minuto.' };
        }
        const actor = await c.auth.login(body.email, body.password, ip, body.portal ?? 'workspace');
        if (await c.mfa.isEnabled(actor.id)) {
          // Senha certa, falta o segundo fator: devolve um desafio de 5 min que não serve como sessão.
          const challenge = await jwt.sign({ sub: actor.id, typ: 'mfa', exp: Math.floor(Date.now() / 1000) + 300 });
          return { mfaRequired: true, challenge };
        }
        return startSession(actor, body.issueToken);
      },
      {
        body: t.Object({
          email: t.String({ minLength: 1, maxLength: 254 }),
          password: t.String({ maxLength: 256 }),
          issueToken: t.Optional(t.Boolean()),
          portal: t.Optional(t.Union([t.Literal('workspace'), t.Literal('platform')])),
        }),
        detail: operation("Auth", "Entrar com senha",
        "Use portal=workspace para a carteira ou portal=platform para o superadmin. issueToken devolve um Bearer além do cookie. Com MFA ativo, a resposta contém um desafio em vez da sessão.", "pub",
        { 200: "Sessão ou desafio MFA.", 401: "Credenciais inválidas.", 422: "Dados inválidos.", 429: "Limite de tentativas." }),
      },
    )
    .post(
      '/mfa',
      async ({ body, jwt, server, request, set, startSession }) => {
        const ip = clientIp(c, request, server);
        if (!ipLimiter.allow(ip ?? 'unknown')) {
          set.status = 429;
          return { error: 'Muitas tentativas. Aguarde um minuto.' };
        }
        const payload = await jwt.verify(body.challenge);
        if (!payload || payload.typ !== 'mfa' || typeof payload.sub !== 'string') {
          set.status = 401;
          return { error: 'Desafio expirado. Entre de novo.' };
        }
        const actor = await c.auth.resolve(payload.sub);
        if (!actor || !(await c.mfa.verify(actor.id, body.code))) {
          await c.audit.record({ at: new Date(), actor: actor ?? { id: 'anonymous', name: '?', role: 'VIEWER' }, action: 'mfa.failed', entityType: 'auth', entityId: payload.sub, before: null, after: null, changes: [], reason: null, via: 'web', ip });
          set.status = 401;
          return { error: 'Código inválido' };
        }
        return startSession(actor, body.issueToken);
      },
      {
        body: t.Object({ challenge: t.String({ maxLength: 2048 }), code: t.String({ maxLength: 32 }), issueToken: t.Optional(t.Boolean()) }),
        detail: operation("Auth", "Completar login com MFA",
        "Troca um desafio válido e o código TOTP ou de recuperação por uma sessão. issueToken inclui o Bearer na resposta.", "pub",
        { 200: "Sessão autenticada.", 401: "Código ou desafio inválido.", 422: "Dados inválidos.", 429: "Limite de tentativas." }),
      },
    )
    .get('/mfa/status', ({ actor, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      return c.mfa.status(actor);
    }, { detail: operation("Auth", "Consultar estado do MFA",
        "Consulta se a conta tem o segundo fator habilitado.", "session",
        { 200: "Estado do segundo fator.", 403: "Exige superadmin." }) })
    .post('/mfa/enroll', async ({ actor, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      const { secret, otpauthUri } = await c.mfa.beginEnroll(actor);
      const qrSvg = await QRCode.toString(otpauthUri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
      return { secret, otpauthUri, qr: `data:image/svg+xml;base64,${Buffer.from(qrSvg).toString('base64')}` };
    }, { detail: operation("Auth", "Iniciar configuração do MFA",
        "Gera o segredo e o QR para o autenticador do superadmin. Confirme um código para ativar o MFA.", "session",
        { 200: "Segredo, URI e QR.", 403: "Exige superadmin.", 422: "MFA já está ativo." }) })
    .post('/mfa/confirm', async ({ actor, body, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      return c.mfa.confirmEnroll(actor, body.code);
    }, { body: t.Object({ code: t.String({ maxLength: 16 }) }), detail: operation("Auth", "Ativar MFA",
        "Valida um código do autenticador do superadmin e devolve códigos de recuperação de uso único.", "session",
        { 200: "MFA ativado.", 403: "Exige superadmin.", 422: "Código inválido ou configuração ausente." }) })
    .post('/mfa/disable', async ({ actor, body, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      await c.mfa.disable(actor, body.code);
      return { ok: true };
    }, { body: t.Object({ code: t.String({ maxLength: 32 }) }), detail: operation("Auth", "Desativar MFA",
        "Desativa o segundo fator do superadmin após validar um código TOTP ou de recuperação.", "session",
        { 200: "MFA desativado.", 403: "Exige superadmin.", 422: "Código inválido." }) })
    .get('/options', async () => ({ magicLink: c.config.mail.provider !== 'disabled', trialSignup: await c.trialSignup.available() }), {
      detail: operation("Auth", "Consultar opções de login",
        "Informa se a instância permite link mágico e avaliação pública.", "pub",
        { 200: "Opções de acesso." }),
    })
    .post(
      '/magic-link',
      async ({ body, server, request, set }) => {
        if (c.config.mail.provider === 'disabled') return ((set.status = 404), { error: 'Login por e-mail desligado' });
        const ip = clientIp(c, request, server);
        if (!ipLimiter.allow(ip ?? 'unknown')) return ((set.status = 429), { error: 'Muitas tentativas. Aguarde um minuto.' });
        await c.magicLinks.request(body.email, ip);
        // Sempre a mesma resposta: não revela se o e-mail tem conta.
        set.status = 202;
        return { ok: true };
      },
      {
        body: t.Object({ email: t.String({ maxLength: 254 }) }),
        detail: operation("Auth", "Pedir link mágico",
        "Enfileira um link de acesso de uso único quando o endereço pode receber o link. A resposta é a mesma para endereços sem conta.", "pub",
        { 202: "Pedido recebido.", 404: "Link mágico desabilitado.", 422: "Dados inválidos.", 429: "Limite de tentativas." }),
      },
    )
    .post(
      '/magic-link/verify',
      async ({ body, jwt, server, request, set, startSession }) => {
        const ip = clientIp(c, request, server);
        if (!ipLimiter.allow(ip ?? 'unknown')) return ((set.status = 429), { error: 'Muitas tentativas. Aguarde um minuto.' });
        const actor = await c.magicLinks.verify(body.token, ip);
        if (await c.mfa.isEnabled(actor.id)) {
          // O link prova o e-mail; quem ligou o MFA ainda passa pelo segundo fator.
          const challenge = await jwt.sign({ sub: actor.id, typ: 'mfa', exp: Math.floor(Date.now() / 1000) + 300 });
          return { mfaRequired: true, challenge };
        }
        return startSession(actor);
      },
      {
        body: t.Object({ token: t.String({ maxLength: 128 }) }),
        detail: operation("Auth", "Entrar com link mágico",
        "Consome o token do link enviado por e-mail. Retorna a sessão ou um desafio quando há MFA.", "pub",
        { 200: "Sessão ou desafio MFA.", 401: "Token inválido ou expirado.", 422: "Dados inválidos.", 429: "Limite de tentativas." }),
      },
    )
    .post('/trial', async ({ body, request, server, set }) => {
      if (!ipLimiter.allow(`trial:${clientIp(c, request, server) ?? 'unknown'}`)) {
        set.status = 429;
        return { error: 'Muitas tentativas. Aguarde um minuto.' };
      }
      await c.trialSignup.request(body.email);
      set.status = 202;
      return { ok: true };
    }, { body: t.Object({ email: t.String({ maxLength: 254 }) }), detail: operation("Auth", "Solicitar avaliação gratuita",
        "Envia um convite de uso único se a avaliação pública estiver aberta e o endereço estiver disponível.", "pub",
        { 202: "Pedido recebido.", 403: "Avaliação indisponível.", 422: "E-mail inválido.", 429: "Limite de tentativas." }) })
    .post('/trial/invitation', async ({ body, request, server, set }) => {
      if (!ipLimiter.allow(`trial-invitation:${clientIp(c, request, server) ?? 'unknown'}`)) {
        set.status = 429;
        return { error: 'Muitas tentativas. Aguarde um minuto.' };
      }
      return { email: await c.trialSignup.invitationEmail(body.token) };
    }, {
      body: t.Object({ token: t.String({ minLength: 43, maxLength: 43 }) }),
      detail: operation("Auth", "Consultar e-mail do convite",
        "Retorna o e-mail associado ao token válido e preserva o convite para a conclusão do cadastro.", "pub",
        { 200: "E-mail do convite.", 422: "Token inválido ou expirado.", 429: "Limite de tentativas." }),
    })
    .post('/trial/complete', async ({ body, request, server, set, startSession }) => {
      if (!ipLimiter.allow(`trial-complete:${clientIp(c, request, server) ?? 'unknown'}`)) {
        set.status = 429;
        return { error: 'Muitas tentativas. Aguarde um minuto.' };
      }
      const { token, ...input } = body;
      const user = await c.trialSignup.complete(token, input);
      const actor = await c.auth.resolve(user.id);
      if (!actor) {
        set.status = 401;
        return { error: 'Conta indisponível' };
      }
      return startSession(actor);
    }, { body: t.Object({ token: t.String({ maxLength: 64 }), name: t.String({ maxLength: 80 }), password: t.String({ minLength: 12, maxLength: 256 }) }), detail: operation("Auth", "Concluir avaliação gratuita",
        "Consome o convite, cria um workspace vazio e inicia a sessão do administrador. O endereço vem do convite.", "pub",
        { 200: "Sessão da nova conta.", 401: "Conta indisponível.", 403: "Avaliação indisponível.", 422: "Token ou dados inválidos.", 429: "Limite de tentativas." }) })
    .post('/logout', ({ cookie, set }) => {
      set.headers['Clear-Site-Data'] = '"cache"';
      cookie[SESSION_COOKIE].set({ value: '', path: c.config.basePath || '/', maxAge: 0, httpOnly: true, sameSite: 'strict', secure: c.config.isProd });
      return { ok: true };
    }, { detail: operation("Auth", "Encerrar sessão web",
        "Limpa o cookie de sessão do navegador e solicita a limpeza do cache.", "pub",
        { 200: "Cookie removido." }) })
    .get('/me', async ({ actor, set }) => {
      if (!actor) {
        set.status = 401;
        return { error: 'Não autenticado' };
      }
      return sessionView(c, actor);
    }, { detail: operation("Auth", "Consultar sessão atual",
        "Retorna a identidade, as permissões, o plano e as flags da conta autenticada.", "session",
        { 200: "Dados da sessão." }) });

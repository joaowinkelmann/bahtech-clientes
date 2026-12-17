import { Elysia, t } from 'elysia';
import QRCode from 'qrcode';
import { clientIp } from '../../Shared/Interfaces/Http';
import type { Actor } from '../Domain/Role';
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
        detail: { tags: ['Auth'], summary: 'Login (cookie httpOnly; issueToken=true devolve Bearer para API/MCP)' },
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
        detail: { tags: ['Auth'], summary: 'Segundo fator (TOTP ou código de recuperação)' },
      },
    )
    .get('/mfa/status', ({ actor, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      return c.mfa.status(actor);
    }, { detail: { tags: ['Auth'] } })
    .post('/mfa/enroll', async ({ actor, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      const { secret, otpauthUri } = await c.mfa.beginEnroll(actor);
      const qrSvg = await QRCode.toString(otpauthUri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
      return { secret, otpauthUri, qr: `data:image/svg+xml;base64,${Buffer.from(qrSvg).toString('base64')}` };
    }, { detail: { tags: ['Auth'], summary: 'Gera segredo TOTP e QR (ativa só após confirmar)' } })
    .post('/mfa/confirm', async ({ actor, body, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      return c.mfa.confirmEnroll(actor, body.code);
    }, { body: t.Object({ code: t.String({ maxLength: 16 }) }), detail: { tags: ['Auth'] } })
    .post('/mfa/disable', async ({ actor, body, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      await c.mfa.disable(actor, body.code);
      return { ok: true };
    }, { body: t.Object({ code: t.String({ maxLength: 32 }) }), detail: { tags: ['Auth'] } })
    .get('/options', async () => ({ magicLink: c.config.mail.provider !== 'disabled', trialSignup: await c.trialSignup.available() }), {
      detail: { tags: ['Auth'], summary: 'Formas de entrar disponíveis (o link por e-mail some sem provedor de e-mail)' },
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
        detail: { tags: ['Auth'], summary: 'Envia um link de acesso de uso único (15 min) para o e-mail, se ele tiver conta' },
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
        detail: { tags: ['Auth'], summary: 'Troca o token do link por uma sessão (POST, para scanners de link não gastarem o token)' },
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
    }, { body: t.Object({ email: t.String({ maxLength: 254 }) }) })
    .post('/trial/invitation', async ({ body, request, server, set }) => {
      if (!ipLimiter.allow(`trial-invitation:${clientIp(c, request, server) ?? 'unknown'}`)) {
        set.status = 429;
        return { error: 'Muitas tentativas. Aguarde um minuto.' };
      }
      return { email: await c.trialSignup.invitationEmail(body.token) };
    }, {
      body: t.Object({ token: t.String({ minLength: 43, maxLength: 43 }) }),
      detail: { tags: ['Auth'], summary: 'Consulta o e-mail do convite sem consumir o token' },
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
    }, { body: t.Object({ token: t.String({ maxLength: 64 }), name: t.String({ maxLength: 80 }), password: t.String({ minLength: 12, maxLength: 256 }) }) })
    .post('/logout', ({ cookie, set }) => {
      set.headers['Clear-Site-Data'] = '"cache"';
      cookie[SESSION_COOKIE].set({ value: '', path: c.config.basePath || '/', maxAge: 0, httpOnly: true, sameSite: 'strict', secure: c.config.isProd });
      return { ok: true };
    }, { detail: { tags: ['Auth'] } })
    .get('/me', async ({ actor, set }) => {
      if (!actor) {
        set.status = 401;
        return { error: 'Não autenticado' };
      }
      return sessionView(c, actor);
    }, { detail: { tags: ['Auth'] } });

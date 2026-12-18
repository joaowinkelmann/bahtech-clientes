import { Elysia, t } from 'elysia';
import { operation } from '../../Shared/Interfaces/OpenApi';
import type { Container } from '../../container';
import { MAX_AVATAR_BYTES } from '../Domain/Avatar';
import { authPlugin } from './AuthPlugin';

/** Perfil do usuário logado: foto. A imagem chega como bytes crus (o navegador já reduziu e converteu para WebP). */
export const profileRoutes = (c: Container) =>
  new Elysia()
    .use(authPlugin(c))
    .put('/api/me/avatar', async ({ actor, request, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      if (Number(request.headers.get('content-length') ?? 0) > MAX_AVATAR_BYTES) {
        return ((set.status = 413), { error: 'Imagem grande demais (máx. 200 KB)' });
      }
      const bytes = new Uint8Array(await request.arrayBuffer());
      await c.avatars.set(actor, bytes);
      return { avatar: await c.avatars.urlOf(actor.id, c.config.basePath) };
    }, { parse: 'none', detail: {
      ...operation('Perfil', 'Atualizar foto de perfil',
        'Envia os bytes de PNG, JPEG ou WebP, até 200 KB. Retorna o endereço da foto.', 'session',
        { 200: 'Foto atualizada.', 413: 'Arquivo acima de 200 KB.', 422: 'Imagem inválida.' }),
      requestBody: { required: true, content: {
        'application/octet-stream': { schema: { type: 'string', format: 'binary' } },
      } },
    } })
    .delete('/api/me/avatar', async ({ actor, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      await c.avatars.remove(actor);
      return { avatar: null };
    }, { detail: operation("Perfil", "Remover foto de perfil",
        "Remove a foto da conta autenticada.", "session",
        { 200: "Foto removida." }) })
    .put('/api/me/email', async ({ actor, body, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      await c.users.requestEmailChange(actor, body.email, body.password);
      set.status = 202;
      return { ok: true };
    }, {
      body: t.Object({ email: t.String({ minLength: 1, maxLength: 254 }), password: t.String({ minLength: 1, maxLength: 256 }) }),
      detail: operation("Perfil", "Solicitar troca de e-mail",
        "Requer a senha atual. Envia o link para o novo endereço e mantém o e-mail atual até a confirmação.", "session",
        { 202: "Confirmação enfileirada.", 401: "Sessão ausente ou senha atual inválida.", 403: "Troca indisponível.", 409: "E-mail já cadastrado.", 422: "Dados inválidos.", 429: "Aguarde antes de pedir outro link." }),
    })
    .post('/api/me/email/confirm', async ({ actor, body, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      return { email: await c.users.confirmEmailChange(actor, body.token) };
    }, {
      body: t.Object({ token: t.String({ minLength: 43, maxLength: 43 }) }),
      detail: operation("Perfil", "Confirmar novo e-mail",
        "Consome o token na mesma conta que iniciou a troca e invalida os links mágicos anteriores.", "session",
        { 200: "Novo e-mail confirmado.", 403: "Troca indisponível.", 422: "Token inválido, expirado ou e-mail indisponível." }),
    })
    .get('/api/avatars/:subject', async ({ actor, params, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      const a = await c.avatars.get(params.subject);
      if (!a) return ((set.status = 404), { error: 'Sem foto' });
      return new Response(new Blob([a.bytes as Uint8Array<ArrayBuffer>]), {
        headers: {
          'Content-Type': a.contentType,
          // URL versionada (?v=): pode ficar em cache privado para sempre.
          'Cache-Control': 'private, max-age=31536000, immutable',
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Cross-Origin-Resource-Policy': 'same-origin',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }, { detail: operation("Perfil", "Baixar foto de perfil",
        "Retorna os bytes da foto vinculada ao identificador informado.", "session",
        { 200: "Imagem.", 404: "Foto não encontrada." }, ['image/png', 'image/jpeg', 'image/webp']) });

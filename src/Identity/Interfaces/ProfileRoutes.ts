import { Elysia, t } from 'elysia';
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
    }, { parse: 'none', detail: { tags: ['Perfil'], summary: 'Troca a foto (PNG, JPEG ou WebP, até 200 KB)' } })
    .delete('/api/me/avatar', async ({ actor, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      await c.avatars.remove(actor);
      return { avatar: null };
    }, { detail: { tags: ['Perfil'] } })
    .put('/api/me/email', async ({ actor, body, set }) => {
      if (!actor) return ((set.status = 401), { error: 'Não autenticado' });
      return { email: await c.users.setOwnEmail(actor, body.email) };
    }, {
      body: t.Object({ email: t.Union([t.String({ maxLength: 254 }), t.Null()]) }),
      detail: { tags: ['Perfil'], summary: 'E-mail para entrar por link (null remove)' },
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
    }, { detail: { tags: ['Perfil'] } });

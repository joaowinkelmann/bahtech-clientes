import { Elysia, t } from 'elysia';
import type { Container } from '../../container';
import { authPlugin } from '../../Identity/Interfaces/AuthPlugin';
import { SCOPES } from '../Domain/Access';
import { OAuthError } from '../Application/AccessService';

const oauthError = (e: unknown, set: { status?: number | string; headers: Record<string, string | number> }) => {
  set.headers['cache-control'] = 'no-store';
  if (e instanceof OAuthError) {
    set.status = e.code === 'invalid_client' ? 401 : 400;
    return { error: e.code, error_description: e.message };
  }
  throw e;
};

const html = (title: string, msg: string) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><body style="font:15px system-ui;max-width:32rem;margin:12vh auto;padding:0 1rem;color:#1c2333"><h1 style="font-size:20px">${title}</h1><p>${msg.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`)}</p></body>`,
    { status: 400, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
  );

/** Metadados de descoberta (RFC 8414 e RFC 9728), servidos também nos caminhos que os clientes MCP tentam. */
export const oauthRoutes = (c: Container) => {
  const issuer = c.config.publicUrl;
  const asMeta = () => ({
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [...SCOPES],
  });
  const prMeta = () => ({
    resource: `${issuer}/mcp`,
    authorization_servers: [issuer],
    scopes_supported: [...SCOPES],
    bearer_methods_supported: ['header'],
    resource_name: 'Bahtech Clientes',
  });
  return new Elysia()
    .get('/.well-known/oauth-authorization-server', asMeta, { detail: { tags: ['OAuth'] } })
    .get('/.well-known/oauth-authorization-server/*', asMeta, { detail: { hide: true } })
    .get('/.well-known/openid-configuration', asMeta, { detail: { hide: true } })
    .get('/.well-known/oauth-protected-resource', prMeta, { detail: { tags: ['OAuth'] } })
    .get('/.well-known/oauth-protected-resource/*', prMeta, { detail: { hide: true } })
    .post('/oauth/register', async ({ body, set }) => {
      try {
        set.status = 201;
        set.headers['cache-control'] = 'no-store';
        return await c.access.registerClient((body ?? {}) as never);
      } catch (e) {
        return oauthError(e, set);
      }
    }, { detail: { tags: ['OAuth'], summary: 'Registro dinâmico de cliente (RFC 7591)' } })
    .get('/oauth/authorize', async ({ query, set }) => {
      try {
        const req = await c.access.authorizeRequest(query as Record<string, string>);
        // A tela de consentimento é a própria SPA (com login, se preciso).
        set.status = 302;
        set.headers.location = `${c.config.basePath}/#authorize=${req.id}`;
        return '';
      } catch (e) {
        return html('Não foi possível autorizar', e instanceof Error ? e.message : 'Pedido inválido');
      }
    }, { detail: { tags: ['OAuth'] } })
    .post('/oauth/token', async ({ body, set }) => {
      const b = (body ?? {}) as Record<string, string>;
      set.headers['cache-control'] = 'no-store';
      try {
        if (b.grant_type === 'authorization_code') return await c.access.exchangeCode(b);
        if (b.grant_type === 'refresh_token') return await c.access.refresh(b);
        throw new OAuthError('unsupported_grant_type', 'Use authorization_code ou refresh_token');
      } catch (e) {
        return oauthError(e, set);
      }
    }, { detail: { tags: ['OAuth'], summary: 'Troca código/refresh por token (PKCE)' } });
};

/** Gestão pela tela: API keys, autorizações OAuth e consentimento. */
export const accessRoutes = (c: Container) =>
  new Elysia({ prefix: '/api/access' })
    .use(authPlugin(c))
    .onBeforeHandle(({ actor, set }) => {
      if (!actor) {
        set.status = 401;
        return { error: 'Não autenticado' };
      }
    })
    .get('/info', async ({ actor }) => ({
      mcpUrl: `${c.config.publicUrl}/mcp`,
      serverName: 'bahtech',
      allowed: await c.flags.isEnabled(actor!, 'mcp.access'),
      scopes: SCOPES,
    }), { detail: { tags: ['Conectar IA'] } })
    .get('/keys', ({ actor }) => c.access.list(actor!), { detail: { tags: ['Conectar IA'] } })
    .post('/keys', async ({ actor, body, set }) => {
      if (!(await c.flags.isEnabled(actor!, 'mcp.access'))) {
        set.status = 403;
        return { error: 'Acesso MCP não está no seu plano' };
      }
      set.status = 201;
      return c.access.createKey(actor!, body);
    }, {
      body: t.Object({ name: t.String({ maxLength: 60 }), scopes: t.Array(t.String({ maxLength: 32 }), { maxItems: 4 }), expiresInDays: t.Nullable(t.Integer()) }),
      detail: { tags: ['Conectar IA'], summary: 'Cria API key (o token aparece uma única vez)' },
    })
    .delete('/keys/:id', async ({ actor, params }) => {
      await c.access.revoke(actor!, params.id);
      return { ok: true };
    }, { detail: { tags: ['Conectar IA'], summary: 'Revoga API key ou autorização OAuth' } })
    .get('/oauth/:id', ({ params }) => c.access.pendingInfo(params.id), { detail: { tags: ['OAuth'] } })
    .post('/oauth/:id', async ({ actor, params, body, set }) => {
      if (body.approve && !(await c.flags.isEnabled(actor!, 'mcp.access'))) {
        set.status = 403;
        return { error: 'Acesso MCP não está no seu plano' };
      }
      return c.access.consent(actor!, params.id, body.approve);
    }, { body: t.Object({ approve: t.Boolean() }), detail: { tags: ['OAuth'], summary: 'Consentimento do usuário logado' } });

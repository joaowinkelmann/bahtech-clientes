import { Elysia, t } from 'elysia';
import { operation } from '../../Shared/Interfaces/OpenApi';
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
    .get('/.well-known/oauth-authorization-server', asMeta, { detail: operation("OAuth", "Descobrir servidor de autorização",
        "Publica URLs de autorização, registro e token, grants suportados e método PKCE S256.", "pub",
        { 200: "Metadados OAuth do servidor." }) })
    .get('/.well-known/oauth-authorization-server/*', asMeta, { detail: { hide: true } })
    .get('/.well-known/openid-configuration', asMeta, {
      detail: operation('OAuth', 'Descobrir OAuth pelo caminho de compatibilidade',
        'Retorna os mesmos metadados de autorização OAuth de /.well-known/oauth-authorization-server.', 'pub',
        { 200: 'Metadados OAuth do servidor.' }),
    })
    .get('/.well-known/oauth-protected-resource', prMeta, { detail: operation("OAuth", "Descobrir recurso protegido",
        "Publica o endereço MCP, o servidor de autorização e os escopos aceitos.", "pub",
        { 200: "Metadados do recurso MCP." }) })
    .get('/.well-known/oauth-protected-resource/*', prMeta, { detail: { hide: true } })
    .post('/oauth/register', async ({ body, set }) => {
      try {
        set.status = 201;
        set.headers['cache-control'] = 'no-store';
        return await c.access.registerClient((body ?? {}) as never);
      } catch (e) {
        return oauthError(e, set);
      }
    }, { detail: {
      ...operation('OAuth', 'Registrar cliente OAuth',
        'Registra um cliente público e valida os redirecionamentos. Retorna client_id para o fluxo PKCE.', 'pub',
        { 201: 'Cliente registrado.', 400: 'Registro inválido.' }),
      requestBody: { required: true, content: { 'application/json': { schema: {
        type: 'object', required: ['redirect_uris'], properties: {
          client_name: { type: 'string' },
          redirect_uris: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 10 },
          token_endpoint_auth_method: { type: 'string', enum: ['none'] },
        },
      } } } },
    } })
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
    }, { detail: {
      ...operation('OAuth', 'Iniciar autorização OAuth',
        'Valida cliente e desafio PKCE S256. Redireciona para a tela de consentimento.', 'pub',
        { 302: 'Redirecionamento para consentimento.', 400: 'Pedido OAuth inválido.' }),
      parameters: [
        { name: 'client_id', in: 'query', required: true, schema: { type: 'string' } },
        { name: 'response_type', in: 'query', required: true, schema: { type: 'string', enum: ['code'] } },
        { name: 'code_challenge', in: 'query', required: true, schema: { type: 'string', minLength: 43, maxLength: 128 } },
        { name: 'code_challenge_method', in: 'query', required: true, schema: { type: 'string', enum: ['S256'] } },
        { name: 'redirect_uri', in: 'query', description: 'Obrigatório quando o cliente tem vários destinos registrados.', schema: { type: 'string' } },
        { name: 'scope', in: 'query', description: 'Escopos separados por espaço.', schema: { type: 'string' } },
        { name: 'state', in: 'query', schema: { type: 'string' } },
        { name: 'resource', in: 'query', schema: { type: 'string' } },
      ],
    } })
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
    }, { detail: {
      ...operation('OAuth', 'Emitir ou renovar tokens',
        'Troca o código com code_verifier ou renova o acesso. Na renovação, o refresh token é rotacionado.', 'pub',
        { 200: 'Tokens OAuth.', 400: 'Grant inválido ou não suportado.', 401: 'Cliente OAuth inválido.' }),
      requestBody: { required: true, content: { 'application/x-www-form-urlencoded': { schema: {
        type: 'object', required: ['grant_type', 'client_id'], properties: {
          grant_type: { type: 'string', enum: ['authorization_code', 'refresh_token'] },
          client_id: { type: 'string' },
          code: { type: 'string', description: 'Exigido no grant authorization_code.' },
          code_verifier: { type: 'string', description: 'Exigido no grant authorization_code.' },
          redirect_uri: { type: 'string' },
          refresh_token: { type: 'string', description: 'Exigido no grant refresh_token.' },
        },
      } } } },
    } });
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
    }), { detail: operation("Conectar IA", "Consultar conexão MCP",
        "Retorna URL do servidor, escopos de leitura e escrita e disponibilidade de acesso para a conta.", "session",
        { 200: "Configuração MCP." }) })
    .get('/keys', ({ actor }) => c.access.list(actor!), { detail: operation("Conectar IA", "Listar credenciais",
        "Lista as chaves MCP e as autorizações OAuth da conta, sem o valor dos tokens.", "session",
        { 200: "Credenciais da conta." }) })
    .post('/keys', async ({ actor, body, set }) => {
      if (!(await c.flags.isEnabled(actor!, 'mcp.access'))) {
        set.status = 403;
        return { error: 'Acesso MCP não está no seu plano' };
      }
      set.status = 201;
      return c.access.createKey(actor!, body);
    }, {
      body: t.Object({ name: t.String({ maxLength: 60 }), scopes: t.Array(t.String({ maxLength: 32 }), { maxItems: 4 }), expiresInDays: t.Nullable(t.Integer()) }),
      detail: operation("Conectar IA", "Criar chave MCP",
        "Cria chave para os escopos solicitados. O token só aparece nesta resposta e exige que o acesso MCP esteja habilitado.", "session",
        { 201: "Chave e token.", 403: "Acesso MCP ou papel indisponível.", 422: "Nome, escopos ou validade inválidos." }),
    })
    .delete('/keys/:id', async ({ actor, params }) => {
      await c.access.revoke(actor!, params.id);
      return { ok: true };
    }, { detail: operation("Conectar IA", "Revogar credencial MCP",
        "Revoga uma chave ou autorização OAuth própria pelo ID.", "session",
        { 200: "Pedido de revogação processado." }) })
    .get('/oauth/:id', ({ params }) => c.access.pendingInfo(params.id), { detail: operation("OAuth", "Consultar consentimento pendente",
        "Retorna os dados do cliente e os escopos solicitados para exibir na tela de consentimento.", "session",
        { 200: "Detalhes do pedido.", 500: "O pedido pendente expirou ou não foi encontrado." }) })
    .post('/oauth/:id', async ({ actor, params, body, set }) => {
      if (body.approve && !(await c.flags.isEnabled(actor!, 'mcp.access'))) {
        set.status = 403;
        return { error: 'Acesso MCP não está no seu plano' };
      }
      return c.access.consent(actor!, params.id, body.approve);
    }, { body: t.Object({ approve: t.Boolean() }), detail: operation("OAuth", "Registrar decisão de consentimento",
        "Aceita ou recusa o pedido e retorna o redirecionamento ao cliente OAuth. Aprovar exige acesso MCP habilitado.", "session",
        { 200: "Resultado com destino de redirecionamento.", 403: "Acesso MCP indisponível.", 422: "Dados inválidos.", 500: "Pedido pendente expirado ou ausente." }) });

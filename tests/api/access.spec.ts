import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'bun:test';
import { SUPER, setup } from './helpers';

let api: Awaited<ReturnType<typeof setup>>;
let root: string, ent: string, free: string;
const tools = async (token: string) => {
  const r = await api.call('POST', '/mcp', { token, headers: { accept: 'application/json, text/event-stream' }, body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
  return { status: r.status, names: (r.json?.result?.tools ?? []).map((x: { name: string }) => x.name) as string[], headers: r.headers };
};

beforeAll(async () => {
  api = await setup();
  root = await api.login(SUPER.email, SUPER.password);
  await api.call('POST', '/api/users', { token: root, body: { email: 'conta.ent@example.test', name: 'Ent', password: 'senha-forte-123', role: 'ADMIN', plan: 'ENTERPRISE' } });
  await api.call('POST', '/api/users', { token: root, body: { email: 'conta.free@example.test', name: 'Free', password: 'senha-forte-123', role: 'ADMIN' } });
  ent = await api.login('conta.ent@example.test', 'senha-forte-123');
  free = await api.login('conta.free@example.test', 'senha-forte-123');
});

describe('Conectar IA: API keys', () => {
  it('chave de leitura só enxerga ferramentas de leitura; revogada para de funcionar', async () => {
    const k = await api.call('POST', '/api/access/keys', { token: ent, body: { name: 'Claude Code', scopes: ['customers.read'], expiresInDays: 30 } });
    expect(k.status).toBe(201);
    const t = await tools(k.json.token);
    expect(t.status).toBe(200);
    expect(t.names).toContain('buscar_clientes');
    expect(t.names).not.toContain('cadastrar_cliente');
    const full = await api.call('POST', '/api/access/keys', { token: ent, body: { name: 'Cursor', scopes: ['customers.read', 'customers.write'], expiresInDays: null } });
    expect((await tools(full.json.token)).names).toContain('cadastrar_cliente');
    await api.call('DELETE', `/api/access/keys/${k.json.key.id}`, { token: ent });
    expect((await tools(k.json.token)).status).toBe(401);
  });

  it('a chave só vale no /mcp, não na API REST', async () => {
    const k = await api.call('POST', '/api/access/keys', { token: ent, body: { name: 'x', scopes: ['customers.read'], expiresInDays: 1 } });
    expect((await api.call('GET', '/api/customers', { token: k.json.token })).status).toBe(401);
  });

  it('plano sem MCP não cria chave', async () => {
    expect((await api.call('POST', '/api/access/keys', { token: free, body: { name: 'x', scopes: ['customers.read'], expiresInDays: 1 } })).status).toBe(403);
    expect((await api.call('GET', '/api/access/info', { token: free })).json.allowed).toBe(false);
  });
});

describe('Conectar IA: OAuth 2.1 de ponta a ponta', () => {
  it('descoberta → registro → authorize → consentimento → token → MCP', async () => {
    const un = await tools('');
    expect(un.status).toBe(401);
    expect(un.headers.get('www-authenticate')).toContain('resource_metadata="http://localhost:8080/.well-known/oauth-protected-resource"');
    const pr = await api.call('GET', '/.well-known/oauth-protected-resource');
    expect(pr.json.authorization_servers).toEqual(['http://localhost:8080']);
    const as = await api.call('GET', '/.well-known/oauth-authorization-server');
    expect(as.json.code_challenge_methods_supported).toEqual(['S256']);
    expect(as.headers.get('access-control-allow-origin')).toBe('*');

    const reg = await api.call('POST', '/oauth/register', { body: { client_name: 'Claude Code', redirect_uris: ['http://localhost:8765/callback'] }, headers: { origin: 'https://claude.ai' } });
    expect(reg.status).toBe(201);
    const verifier = crypto.randomUUID() + crypto.randomUUID();
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const q = new URLSearchParams({ response_type: 'code', client_id: reg.json.client_id, redirect_uri: 'http://localhost:8765/callback', code_challenge: challenge, code_challenge_method: 'S256', state: 'abc', scope: 'customers.read customers.write' });
    const authz = await api.app.handle(new Request(`http://localhost/oauth/authorize?${q}`));
    expect(authz.status).toBe(302);
    const id = authz.headers.get('location')!.split('#authorize=')[1]!;
    expect((await api.call('GET', `/api/access/oauth/${id}`, { token: ent })).json.clientName).toBe('Claude Code');
    const consent = await api.call('POST', `/api/access/oauth/${id}`, { token: ent, body: { approve: true } });
    const code = new URL(consent.json.redirectTo).searchParams.get('code')!;

    const form = new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: reg.json.client_id, redirect_uri: 'http://localhost:8765/callback' });
    const tok = await api.app.handle(new Request('http://localhost/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form }));
    expect(tok.status).toBe(200);
    expect(tok.headers.get('cache-control')).toBe('no-store');
    const body = await tok.json();
    expect((await tools(body.access_token)).names).toContain('cadastrar_cliente');
    const keys = await api.call('GET', '/api/access/keys', { token: ent });
    expect(keys.json.some((k: { kind: string; clientName: string }) => k.kind === 'oauth' && k.clientName === 'Claude Code')).toBe(true);

    const bad = await api.app.handle(new Request('http://localhost/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe('invalid_grant');
  });

  it('authorize com cliente desconhecido não redireciona para lugar nenhum', async () => {
    const r = await api.app.handle(new Request('http://localhost/oauth/authorize?client_id=nope&redirect_uri=https://evil.example/cb&response_type=code'));
    expect(r.status).toBe(400);
    expect(r.headers.get('location')).toBeNull();
  });
});

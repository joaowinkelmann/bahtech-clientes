import { beforeAll, describe, expect, it } from 'bun:test';
import { customerBody, setup, SUPER } from './helpers';

let ctx: Awaited<ReturnType<typeof setup>>;
let root: string, ana: string, anaId: string;

beforeAll(async () => {
  process.env.METRICS_TOKEN = 'metrics-token-de-teste';
  ctx = await setup();
  root = await ctx.login(SUPER.email, SUPER.password);
  anaId = (await ctx.call('POST', '/api/users', { token: root, body: { email: 'ana@example.test', name: 'Ana', password: 'senha-forte-123', role: 'ADMIN' } })).json.id;
  ana = await ctx.login('ana@example.test', 'senha-forte-123');
  await ctx.call('POST', '/api/customers', { token: ana, body: { ...customerBody, name: '=HYPERLINK("x")' } });
});

describe('Console do superadmin', () => {
  it('visão geral do sistema só para superadmin', async () => {
    expect((await ctx.call('GET', '/api/admin/system', { token: ana })).status).toBe(403);
    const r = await ctx.call('GET', '/api/admin/system', { token: root });
    expect(r.status).toBe(200);
    expect(r.json.app.version).toBe('1.2.3-test');
    expect(r.json.container.memoryBytes).toBeGreaterThan(0);
    expect(r.json.http.requests).toBeGreaterThan(0);
    expect(JSON.stringify(r.json)).not.toContain('password');
  });

  it('/metrics só com token e em formato Prometheus', async () => {
    expect((await ctx.call('GET', '/metrics')).status).toBe(404);
    const r = await ctx.call('GET', '/metrics', { headers: { authorization: 'Bearer metrics-token-de-teste' } });
    expect(r.json).toContain('bahtech_http_requests_total');
    expect(r.json).toContain('bahtech_build_info{version="1.2.3-test"');
  });
});

describe('Feature flags por usuário', () => {
  it('/me traz as flags avaliadas', async () => {
    const me = await ctx.call('GET', '/api/auth/me', { token: ana });
    expect(me.json.plan).toBe('FREE');
    expect(me.json.flags).toMatchObject({ 'customers.export_csv': false, 'mcp.access': false, 'ui.dark_mode': false, 'customers.history': true });
  });

  it('CSV fica bloqueado até ligar a flag para o usuário; células perigosas são neutralizadas', async () => {
    expect((await ctx.call('GET', '/api/customers/export.csv', { token: ana })).status).toBe(403);
    expect((await ctx.call('PUT', '/api/admin/flags/customers.export_csv', { token: ana, body: { userId: anaId, enabled: true } })).status).toBe(403);
    await ctx.call('PUT', '/api/admin/flags/customers.export_csv', { token: root, body: { userId: anaId, enabled: true } });
    const r = await ctx.call('GET', '/api/customers/export.csv', { token: ana });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/csv');
    expect(r.json).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it('plano: subir para Enterprise libera MCP e dark mode; override do usuário desliga', async () => {
    expect((await ctx.call('PUT', `/api/users/${anaId}/plan`, { token: ana, body: { plan: 'ENTERPRISE' } })).status).toBe(403);
    await ctx.call('PUT', `/api/users/${anaId}/plan`, { token: root, body: { plan: 'ENTERPRISE' } });
    const me = await ctx.call('GET', '/api/auth/me', { token: ana });
    expect(me.json.flags).toMatchObject({ 'mcp.access': true, 'ui.dark_mode': true });
    await ctx.call('PUT', '/api/admin/flags/mcp.access', { token: root, body: { userId: anaId, enabled: false } });
    const r = await ctx.call('POST', '/mcp', { token: ana, headers: { accept: 'application/json, text/event-stream' }, body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
    expect(r.status).toBe(403);
  });

  it('flag desconhecida = 422', async () => {
    expect((await ctx.call('PUT', '/api/admin/flags/xpto', { token: root, body: { enabled: true } })).status).toBe(422);
  });
});

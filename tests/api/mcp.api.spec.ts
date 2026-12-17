import { beforeAll, describe, expect, it } from 'bun:test';
import { customerBody, setup, SUPER } from './helpers';

let ctx: Awaited<ReturnType<typeof setup>>;
let root: string, viewer: string;

const rpc = (token: string | undefined, method: string, params: unknown = {}) =>
  ctx.call('POST', '/mcp', {
    token,
    headers: { accept: 'application/json, text/event-stream' },
    body: { jsonrpc: '2.0', id: 1, method, params },
  });

beforeAll(async () => {
  ctx = await setup();
  root = await ctx.login(SUPER.email, SUPER.password);
  await ctx.call('POST', '/api/users', { token: root, body: { email: 'vic@example.test', name: 'Vic', password: 'senha-forte-123', role: 'VIEWER', plan: 'ENTERPRISE' } });
  viewer = await ctx.login('vic@example.test', 'senha-forte-123');
});

describe('MCP', () => {
  it('exige Bearer', async () => {
    expect((await rpc(undefined, 'tools/list')).status).toBe(401);
  });

  it('lista só as ferramentas do papel', async () => {
    const v = (await rpc(viewer, 'tools/list')).json.result.tools.map((t: any) => t.name);
    expect(v).toContain('buscar_clientes');
    expect(v).not.toContain('cadastrar_cliente');
    const r = (await rpc(root, 'tools/list')).json.result.tools.map((t: any) => t.name);
    expect(r).toEqual(expect.arrayContaining(['cadastrar_cliente', 'alterar_status_cliente', 'historico_cliente']));
  });

  it('cadastra via MCP e audita com canal mcp', async () => {
    const r = await rpc(root, 'tools/call', { name: 'cadastrar_cliente', arguments: customerBody });
    const created = r.json.result.structuredContent;
    expect(created.status).toBe('PENDING');
    const hist = await rpc(root, 'tools/call', { name: 'historico_cliente', arguments: { id: created.id } });
    expect(hist.json.result.structuredContent.items[0].via).toBe('mcp');
  });

  it('erro de domínio volta como isError', async () => {
    const r = await rpc(root, 'tools/call', { name: 'cadastrar_cliente', arguments: { ...customerBody, cpf: '123' } });
    expect(r.json.result.isError).toBe(true);
  });
});

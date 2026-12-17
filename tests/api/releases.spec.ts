import { beforeAll, describe, expect, it } from 'bun:test';
import { SUPER, setup } from './helpers';

let api: Awaited<ReturnType<typeof setup>>;
let root: string, admin: string, mod: string, accountId: string;

beforeAll(async () => {
  api = await setup();
  root = await api.login(SUPER.email, SUPER.password);
  const a = await api.call('POST', '/api/users', { token: root, body: { email: 'conta.x@example.test', name: 'Cliente X', password: 'senha-forte-123', role: 'ADMIN' } });
  accountId = a.json.id;
  admin = await api.login('conta.x@example.test', 'senha-forte-123');
  await api.call('POST', '/api/users', { token: admin, body: { email: 'mod.x@example.test', name: 'Mod X', password: 'senha-forte-123', role: 'MODERATOR' } });
  mod = await api.login('mod.x@example.test', 'senha-forte-123');
});

const flag = async (token: string) => (await api.call('GET', '/api/auth/me', { token })).json.flags['ui.compact_table'];

describe('Canais de release (API)', () => {
  it('conta entra no canary e sai para o estável na hora, com todos os usuários dela, sem novo login', async () => {
    expect(await flag(admin)).toBe(false);
    expect((await api.call('PUT', `/api/admin/accounts/${accountId}/channel`, { token: root, body: { channel: 'canary' } })).status).toBe(200);
    expect(await flag(admin)).toBe(true);
    expect(await flag(mod)).toBe(true);
    expect((await api.call('PUT', `/api/admin/accounts/${accountId}/channel`, { token: root, body: { channel: 'stable' } })).status).toBe(200);
    expect(await flag(mod)).toBe(false);
    expect((await api.call('GET', '/api/auth/me', { token: admin })).json.actor.channel).toBe('stable');
  });

  it('rollout e promoção pelo console; a conta fixada no estável só recebe quando a feature chega ao estável', async () => {
    const r = await api.call('PUT', '/api/admin/flags/ui.compact_table/rollout', { token: root, body: { stage: 'canary', percent: 100 } });
    expect(r.json.find((f: { key: string }) => f.key === 'ui.compact_table')).toMatchObject({ stage: 'canary', percent: 100 });
    expect(await flag(admin)).toBe(false);
    await api.call('PUT', '/api/admin/flags/ui.compact_table/rollout', { token: root, body: { stage: 'stable', percent: 0 } });
    expect(await flag(admin)).toBe(true);
  });

  it('só o superadmin muda canal e rollout', async () => {
    expect((await api.call('PUT', `/api/admin/accounts/${accountId}/channel`, { token: admin, body: { channel: 'canary' } })).status).toBe(403);
    expect((await api.call('PUT', '/api/admin/flags/ui.compact_table/rollout', { token: admin, body: { stage: 'stable', percent: 0 } })).status).toBe(403);
  });

  it('SSE: a tela aberta é avisada da mudança', async () => {
    expect((await api.call('GET', '/api/events')).status).toBe(401);
    const ctrl = new AbortController();
    const res = await api.app.handle(new Request('http://localhost/api/events', { headers: { authorization: `Bearer ${admin}` }, signal: ctrl.signal }));
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    await reader.read(); // retry
    await api.call('PUT', `/api/admin/accounts/${accountId}/channel`, { token: root, body: { channel: 'default' } });
    const { value } = await reader.read();
    expect(dec.decode(value)).toContain('event: flags');
    ctrl.abort();
  });
});

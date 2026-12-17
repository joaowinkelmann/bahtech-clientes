import { beforeAll, describe, expect, it } from 'bun:test';
import { MemoryMailer } from '../../src/Messaging/Infrastructure/Mailers';
import { SUPER, setup } from './helpers';

let api: Awaited<ReturnType<typeof setup>>;
const mailer = new MemoryMailer();
let admin: string;

const linkToken = () => {
  const last = mailer.sent.at(-1)!;
  return /#magic=([A-Za-z0-9_-]+)/.exec(last.text)![1]!;
};

beforeAll(async () => {
  api = await setup({ mailer });
  const root = await api.login(SUPER.email, SUPER.password);
  await api.call('POST', '/api/users', { token: root, body: { email: 'ana@example.test', name: 'Ana', role: 'ADMIN', password: 'senha-forte-123' } });
  admin = await api.login('ana@example.test', 'senha-forte-123');
});

describe('Login por link mágico (API)', () => {
  it('anuncia a opção', async () => {
    expect((await api.call('GET', '/api/auth/options')).json).toEqual({ magicLink: true, trialSignup: false });
  });

  it('usuário cadastra o próprio e-mail; superadmin não pode', async () => {
    const r = await api.call('PUT', '/api/me/email', { token: admin, body: { email: ' Ana@Exemplo.com ' } });
    expect(r.json.email).toBe('ana@exemplo.com');
    expect((await api.call('GET', '/api/auth/me', { token: admin })).json.email).toBe('ana@exemplo.com');
    expect((await api.call('PUT', '/api/me/email', { token: admin, body: { email: 'sem-arroba' } })).status).toBe(422);
    const root = await api.login(SUPER.email, SUPER.password);
    expect((await api.call('PUT', '/api/me/email', { token: root, body: { email: 'root@exemplo.com' } })).status).toBe(403);
  });

  it('mesma resposta para e-mail com e sem conta', async () => {
    const before = mailer.sent.length;
    const none = await api.call('POST', '/api/auth/magic-link', { body: { email: 'ninguem@exemplo.com' } });
    expect(none.status).toBe(202);
    await api.c.outbox.drain();
    expect(mailer.sent.length).toBe(before);
  });

  it('envia o link, entra uma vez e o link não serve de novo', async () => {
    const r = await api.call('POST', '/api/auth/magic-link', { body: { email: 'ANA@exemplo.com' } });
    expect(r.status).toBe(202);
    await api.c.outbox.drain();
    expect(mailer.sent.at(-1)!.to).toBe('ana@exemplo.com');
    const token = linkToken();
    const ok = await api.call('POST', '/api/auth/magic-link/verify', { body: { token } });
    expect(ok.status).toBe(200);
    expect(ok.json.actor.name).toBe('Ana');
    expect(ok.headers.get('set-cookie')).toContain('HttpOnly');
    expect((await api.call('POST', '/api/auth/magic-link/verify', { body: { token } })).status).toBe(401);
  });

  it('token inventado dá 401', async () => {
    expect((await api.call('POST', '/api/auth/magic-link/verify', { body: { token: 'x'.repeat(43) } })).status).toBe(401);
  });
});

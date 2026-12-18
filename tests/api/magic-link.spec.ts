import { beforeAll, describe, expect, it } from 'bun:test';
import { MemoryMailer } from '../../src/Messaging/Infrastructure/Mailers';
import { SUPER, setup } from './helpers';

let api: Awaited<ReturnType<typeof setup>>;
const mailer = new MemoryMailer();

const linkToken = (box = mailer) => {
  const last = box.sent.at(-1)!;
  return /#magic=([A-Za-z0-9_-]+)/.exec(last.text)![1]!;
};

beforeAll(async () => {
  api = await setup({ mailer });
  const root = await api.login(SUPER.email, SUPER.password);
  await api.call('POST', '/api/users', { token: root, body: { email: 'ana@example.test', name: 'Ana', role: 'ADMIN', password: 'senha-forte-123' } });
});

describe('Login por link mágico (API)', () => {
  it('anuncia a opção', async () => {
    expect((await api.call('GET', '/api/auth/options')).json).toEqual({ magicLink: true, trialSignup: false });
  });

  it('confirma a troca uma vez na mesma conta e invalida links de acesso anteriores', async () => {
    const mailer = new MemoryMailer();
    const api = await setup({ mailer });
    const password = 'senha-forte-123';
    const root = await api.login(SUPER.email, SUPER.password);
    await api.call('POST', '/api/users', { token: root, body: { email: 'ana@example.test', name: 'Ana', role: 'ADMIN', password } });
    const admin = await api.login('ana@example.test', password);
    await api.call('POST', '/api/auth/magic-link', { body: { email: 'ana@example.test' } });
    await api.c.outbox.drain();
    const oldToken = linkToken(mailer);
    const body = { email: ' ANA@Exemplo.com ', password: 'senha-forte-123' };
    expect((await api.call('PUT', '/api/me/email', { token: admin, body: { ...body, password: 'errada' } })).status).toBe(401);
    expect((await api.call('PUT', '/api/me/email', { token: admin, body: { ...body, email: 'sem-arroba' } })).status).toBe(422);
    expect((await api.call('PUT', '/api/me/email', { token: admin, body })).status).toBe(202);
    expect((await api.call('PUT', '/api/me/email', { token: admin, body })).status).toBe(429);
    expect((await api.call('GET', '/api/auth/me', { token: admin })).json.email).toBe('ana@example.test');
    await api.c.outbox.drain();
    expect(mailer.sent.at(-1)!.to).toBe('ana@exemplo.com');
    const token = /#email-change=([A-Za-z0-9_-]+)/.exec(mailer.sent.at(-1)!.text)![1]!;
    await api.call('POST', '/api/users', { token: root, body: { ...body, email: 'outro@example.test', name: 'Outro', role: 'VIEWER' } });
    const other = await api.login('outro@example.test', body.password);
    expect((await api.call('POST', '/api/me/email/confirm', { token: other, body: { token } })).status).toBe(422);
    expect((await api.call('POST', '/api/me/email/confirm', { body: { token } })).status).toBe(401);
    expect((await api.call('PUT', '/api/me/email', { token: root, body })).status).toBe(403);
    expect((await api.call('POST', '/api/me/email/confirm', { token: admin, body: { token } })).json).toEqual({ email: 'ana@exemplo.com' });
    expect((await api.call('POST', '/api/me/email/confirm', { token: admin, body: { token } })).status).toBe(422);
    expect((await api.call('GET', '/api/auth/me', { token: admin })).json.email).toBe('ana@exemplo.com');
    expect((await api.call('POST', '/api/auth/magic-link/verify', { body: { token: oldToken } })).status).toBe(401);
    expect(await api.login('ana@exemplo.com', body.password)).toBeTruthy();
  });

  it('mesma resposta para e-mail com e sem conta', async () => {
    const before = mailer.sent.length;
    const none = await api.call('POST', '/api/auth/magic-link', { body: { email: 'ninguem@exemplo.com' } });
    expect(none.status).toBe(202);
    await api.c.outbox.drain();
    expect(mailer.sent.length).toBe(before);
  });

  it('envia o link, entra uma vez e o link não serve de novo', async () => {
    const r = await api.call('POST', '/api/auth/magic-link', { body: { email: 'ANA@example.test' } });
    expect(r.status).toBe(202);
    await api.c.outbox.drain();
    expect(mailer.sent.at(-1)!.to).toBe('ana@example.test');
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

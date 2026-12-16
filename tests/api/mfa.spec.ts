import { beforeAll, describe, expect, it } from 'bun:test';
import { totp } from '../../src/Identity/Domain/Totp';
import { SUPER, setup } from './helpers';

let api: Awaited<ReturnType<typeof setup>>;
let root: string;

beforeAll(async () => {
  api = await setup();
  root = await api.login(SUPER.username, SUPER.password);
});

describe('MFA do superadmin (API)', () => {
  let secret = '';
  let recovery: string[] = [];

  it('cadastro com QR e confirmação', async () => {
    const e = await api.call('POST', '/api/auth/mfa/enroll', { token: root });
    expect(e.status).toBe(200);
    expect(e.json.qr).toStartWith('data:image/svg+xml;base64,');
    secret = e.json.secret;
    const c = await api.call('POST', '/api/auth/mfa/confirm', { token: root, body: { code: totp(secret, Date.now()) } });
    expect(c.status).toBe(200);
    recovery = c.json.recoveryCodes;
    expect((await api.call('GET', '/api/auth/mfa/status', { token: root })).json.enabled).toBe(true);
  });

  it('login pede o segundo fator; o desafio não vale como sessão', async () => {
    const l = await api.call('POST', '/api/auth/login', { body: { username: SUPER.username, password: SUPER.password, issueToken: true } });
    expect(l.json).toMatchObject({ mfaRequired: true });
    expect(l.json.token).toBeUndefined();
    expect(l.headers.get('set-cookie')).toBeNull();
    expect((await api.call('GET', '/api/auth/me', { token: l.json.challenge })).status).toBe(401);
    expect((await api.call('POST', '/api/auth/mfa', { body: { challenge: l.json.challenge, code: '000000' } })).status).toBe(401);
    const ok = await api.call('POST', '/api/auth/mfa', { body: { challenge: l.json.challenge, code: recovery[0], issueToken: true } });
    expect(ok.status).toBe(200);
    expect((await api.call('GET', '/api/auth/me', { token: ok.json.token })).json.actor.role).toBe('SUPERADMIN');
  });

  it('um token de sessão não serve como desafio', async () => {
    expect((await api.call('POST', '/api/auth/mfa', { body: { challenge: root, code: recovery[1] } })).status).toBe(401);
  });

  it('admin comum não tem MFA (por enquanto)', async () => {
    await api.call('POST', '/api/users', { token: root, body: { username: 'adm.mfa', name: 'Adm', password: 'senha-forte-123', role: 'ADMIN' } });
    const a = await api.login('adm.mfa', 'senha-forte-123');
    expect((await api.call('POST', '/api/auth/mfa/enroll', { token: a })).status).toBe(403);
  });
});

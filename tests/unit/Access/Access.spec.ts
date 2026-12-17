import { beforeEach, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { AccessService } from '../../../src/Access/Application/AccessService';
import { InMemoryAccessStore } from '../../../src/Access/Infrastructure/InMemoryAccessStore';
import { InMemoryAuditLog } from '../../../src/Audit/Infrastructure/InMemoryAuditLog';
import { Role, type Actor } from '../../../src/Identity/Domain/Role';
import { DomainError, ForbiddenError } from '../../../src/Shared/Domain/DomainError';

const ana: Actor = { id: '11111111-1111-4111-8111-111111111111', name: 'Ana', role: Role.Admin, plan: 'ENTERPRISE' };
const bia: Actor = { id: '22222222-2222-4222-8222-222222222222', name: 'Bia', role: Role.Moderator, plan: 'ENTERPRISE' };
const s256 = (v: string) => createHash('sha256').update(v).digest('base64url');

let clock = Date.parse('2026-12-17T12:00:00Z');
let svc: AccessService;
let audit: InMemoryAuditLog;
const actors = new Map([[ana.id, ana], [bia.id, bia]]);
beforeEach(() => {
  clock = Date.parse('2026-12-17T12:00:00Z');
  audit = new InMemoryAuditLog();
  svc = new AccessService(new InMemoryAccessStore(), audit, { resolveActor: async (id) => actors.get(id) ?? null, now: () => clock });
});

describe('API keys (tokens pessoais)', () => {
  it('cria, mostra uma vez, guarda só o hash e resolve o dono com escopos', async () => {
    const { token, key } = await svc.createKey(ana, { name: 'Notebook', scopes: ['customers.read'], expiresInDays: 30 });
    expect(token).toStartWith('bt_pat_');
    expect(JSON.stringify(await svc.list(ana))).not.toContain(token);
    expect(key.prefix).toBe(token.slice(0, 14));
    const r = await svc.resolveBearer(token);
    expect(r).toMatchObject({ actor: { id: ana.id }, scopes: ['customers.read'] });
  });

  it('revogada ou vencida deixa de valer; só o dono revoga', async () => {
    const { token, key } = await svc.createKey(ana, { name: 'x', scopes: ['customers.read', 'customers.write'], expiresInDays: 1 });
    await expect(svc.revoke(bia, key.id)).rejects.toBeInstanceOf(ForbiddenError);
    clock += 2 * 86_400_000;
    expect(await svc.resolveBearer(token)).toBeNull();
    const k2 = await svc.createKey(ana, { name: 'y', scopes: ['customers.read'], expiresInDays: null });
    await svc.revoke(ana, k2.key.id);
    expect(await svc.resolveBearer(k2.token)).toBeNull();
  });

  it('valida nome e escopos; superadmin (só .env) não cria chave', async () => {
    await expect(svc.createKey(ana, { name: '', scopes: ['customers.read'], expiresInDays: 30 })).rejects.toBeInstanceOf(DomainError);
    await expect(svc.createKey(ana, { name: 'x', scopes: ['tudo' as never], expiresInDays: 30 })).rejects.toBeInstanceOf(DomainError);
    await expect(svc.createKey({ id: 'superadmin', name: 'root', role: Role.SuperAdmin }, { name: 'x', scopes: ['customers.read'], expiresInDays: 30 })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('OAuth 2.1 (MCP)', () => {
  const verifier = 'v'.repeat(64);

  async function register(redirect = 'http://localhost:8765/callback') {
    return svc.registerClient({ client_name: 'Claude Code', redirect_uris: [redirect] });
  }

  it('registro dinâmico aceita loopback, https e esquema de app; recusa http público', async () => {
    expect((await register()).client_id).toBeTruthy();
    await register('https://claude.ai/api/mcp/auth_callback');
    await register('cursor://anysphere.cursor-retrieval/oauth/callback');
    await expect(register('http://evil.example.com/cb')).rejects.toBeInstanceOf(DomainError);
    await expect(register('javascript:alert(1)')).rejects.toBeInstanceOf(DomainError);
  });

  it('fluxo completo: authorize (PKCE S256) → consentimento → code → token → refresh com rotação', async () => {
    const c = await register();
    const req = await svc.authorizeRequest({ response_type: 'code', client_id: c.client_id, redirect_uri: 'http://localhost:8765/callback', code_challenge: s256(verifier), code_challenge_method: 'S256', scope: 'customers.read', state: 'xyz' });
    expect(req.clientName).toBe('Claude Code');
    const { redirectTo } = await svc.consent(ana, req.id, true);
    const u = new URL(redirectTo);
    expect(u.searchParams.get('state')).toBe('xyz');
    const code = u.searchParams.get('code')!;
    const t = await svc.exchangeCode({ code, code_verifier: verifier, client_id: c.client_id, redirect_uri: 'http://localhost:8765/callback' });
    expect(t).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'customers.read' });
    expect((await svc.resolveBearer(t.access_token))?.actor.id).toBe(ana.id);
    // código é de uso único
    await expect(svc.exchangeCode({ code, code_verifier: verifier, client_id: c.client_id, redirect_uri: 'http://localhost:8765/callback' })).rejects.toBeInstanceOf(DomainError);
    const t2 = await svc.refresh({ refresh_token: t.refresh_token, client_id: c.client_id });
    expect(t2.access_token).not.toBe(t.access_token);
    expect(await svc.resolveBearer(t.access_token)).toBeNull();
    // a autorização aparece na lista do usuário
    const [auth] = (await svc.list(ana)).filter((k) => k.kind === 'oauth');
    expect(auth!.clientName).toBe('Claude Code');
    // reusar um refresh já rotacionado = token vazado: a autorização inteira cai
    await expect(svc.refresh({ refresh_token: t.refresh_token, client_id: c.client_id })).rejects.toBeInstanceOf(DomainError);
    expect(await svc.resolveBearer(t2.access_token)).toBeNull();
    expect((await svc.list(ana)).filter((k) => k.kind === 'oauth')).toHaveLength(0);
  });

  it('negar o consentimento volta com access_denied', async () => {
    const c = await register();
    const req = await svc.authorizeRequest({ response_type: 'code', client_id: c.client_id, redirect_uri: 'http://localhost:8765/callback', code_challenge: s256(verifier), code_challenge_method: 'S256', state: 's' });
    const { redirectTo } = await svc.consent(ana, req.id, false);
    expect(new URL(redirectTo).searchParams.get('error')).toBe('access_denied');
  });

  it('exige PKCE S256 e redirect_uri registrado; código expira', async () => {
    const c = await register();
    const base = { response_type: 'code', client_id: c.client_id, redirect_uri: 'http://localhost:8765/callback', code_challenge: s256(verifier), code_challenge_method: 'S256' };
    await expect(svc.authorizeRequest({ ...base, code_challenge_method: 'plain' })).rejects.toBeInstanceOf(DomainError);
    await expect(svc.authorizeRequest({ ...base, redirect_uri: 'http://localhost:9999/outro' })).rejects.toBeInstanceOf(DomainError);
    // loopback: a porta pode variar (RFC 8252 §7.3)
    await svc.authorizeRequest({ ...base, redirect_uri: 'http://127.0.0.1:41234/callback'.replace('127.0.0.1', 'localhost') });
    const bad = new URL((await svc.consent(ana, (await svc.authorizeRequest(base)).id, true)).redirectTo).searchParams.get('code')!;
    await expect(svc.exchangeCode({ code: bad, code_verifier: 'errado'.repeat(8), client_id: c.client_id, redirect_uri: base.redirect_uri })).rejects.toBeInstanceOf(DomainError);
    const req = await svc.authorizeRequest(base);
    const code = new URL((await svc.consent(ana, req.id, true)).redirectTo).searchParams.get('code')!;
    clock += 5 * 60_000;
    await expect(svc.exchangeCode({ code, code_verifier: verifier, client_id: c.client_id, redirect_uri: base.redirect_uri })).rejects.toBeInstanceOf(DomainError);
  });
});

import { beforeEach, describe, expect, it } from 'bun:test';
import { InMemoryAuditLog } from '../../../src/Audit/Infrastructure/InMemoryAuditLog';
import { MfaService } from '../../../src/Identity/Application/MfaService';
import { base32Decode, base32Encode, totp, verifyTotp } from '../../../src/Identity/Domain/Totp';
import { Role, type Actor } from '../../../src/Identity/Domain/Role';
import { InMemoryMfaStore } from '../../../src/Identity/Infrastructure/InMemoryMfaStore';
import { DomainError, ForbiddenError } from '../../../src/Shared/Domain/DomainError';

// Vetor do RFC 6238 (SHA-1, segredo ASCII "12345678901234567890").
const RFC_SECRET = base32Encode(new TextEncoder().encode('12345678901234567890'));

describe('TOTP (RFC 6238)', () => {
  it('bate com os vetores oficiais', () => {
    expect(totp(RFC_SECRET, 59_000, 8)).toBe('94287082');
    expect(totp(RFC_SECRET, 1_111_111_109_000, 8)).toBe('07081804');
    expect(totp(RFC_SECRET, 2_000_000_000_000, 8)).toBe('69279037');
  });

  it('base32 ida e volta', () => {
    const bytes = crypto.getRandomValues(new Uint8Array(20));
    expect([...base32Decode(base32Encode(bytes))]).toEqual([...bytes]);
  });

  it('aceita ±1 janela de 30 s e devolve o passo usado', () => {
    const now = 1_700_000_000_000;
    const code = totp(RFC_SECRET, now - 30_000);
    expect(verifyTotp(RFC_SECRET, code, now)).toBe(Math.floor((now - 30_000) / 30_000));
    expect(verifyTotp(RFC_SECRET, totp(RFC_SECRET, now - 90_000), now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, 'abc', now)).toBeNull();
  });
});

const root: Actor = { id: 'superadmin', name: 'root', role: Role.SuperAdmin };
const admin: Actor = { id: 'u1', name: 'Ana', role: Role.Admin };

let clock = 1_800_000_000_000;
let svc: MfaService;
let audit: InMemoryAuditLog;
beforeEach(() => {
  clock = 1_800_000_000_000;
  audit = new InMemoryAuditLog();
  svc = new MfaService(new InMemoryMfaStore(), audit, { key: 'k'.repeat(32), issuer: 'Bahtech', now: () => clock });
});

async function enroll() {
  const { secret, otpauthUri } = await svc.beginEnroll(root);
  const { recoveryCodes } = await svc.confirmEnroll(root, totp(secret, clock));
  return { secret, otpauthUri, recoveryCodes };
}

describe('MFA do superadmin', () => {
  it('cadastro: gera segredo e URI otpauth, só ativa depois de confirmar um código', async () => {
    const { secret, otpauthUri } = await svc.beginEnroll(root);
    expect(otpauthUri).toStartWith('otpauth://totp/Bahtech:root?');
    expect(otpauthUri).toContain(`secret=${secret}`);
    expect(await svc.isEnabled('superadmin')).toBe(false);
    await expect(svc.confirmEnroll(root, '000000')).rejects.toBeInstanceOf(DomainError);
    const { recoveryCodes } = await svc.confirmEnroll(root, totp(secret, clock));
    expect(recoveryCodes).toHaveLength(10);
    expect(await svc.isEnabled('superadmin')).toBe(true);
  });

  it('só o superadmin usa (por enquanto)', async () => {
    await expect(svc.beginEnroll(admin)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('verifica código e recusa reutilizar o mesmo código (replay)', async () => {
    const { secret } = await enroll();
    clock += 60_000;
    const code = totp(secret, clock);
    expect(await svc.verify('superadmin', code)).toBe(true);
    expect(await svc.verify('superadmin', code)).toBe(false);
  });

  it('código de recuperação funciona uma única vez', async () => {
    const { recoveryCodes } = await enroll();
    expect(await svc.verify('superadmin', recoveryCodes[0]!)).toBe(true);
    expect(await svc.verify('superadmin', recoveryCodes[0]!)).toBe(false);
    expect((await svc.status(root)).recoveryCodesLeft).toBe(9);
  });

  it('bloqueia após 5 erros seguidos', async () => {
    const { secret } = await enroll();
    for (let i = 0; i < 5; i++) await svc.verify('superadmin', '000000');
    clock += 60_000;
    expect(await svc.verify('superadmin', totp(secret, clock))).toBe(false);
    clock += 15 * 60_000;
    expect(await svc.verify('superadmin', totp(secret, clock))).toBe(true);
  });

  it('desativar exige um código válido; tudo fica auditado; o segredo não vaza no audit', async () => {
    const { secret } = await enroll();
    await expect(svc.disable(root, '000000')).rejects.toBeInstanceOf(DomainError);
    clock += 60_000;
    await svc.disable(root, totp(secret, clock));
    expect(await svc.isEnabled('superadmin')).toBe(false);
    const entries = await audit.list({ entityType: 'auth' });
    expect(entries.map((e) => e.action).sort()).toEqual(['mfa.disabled', 'mfa.enabled']);
    expect(JSON.stringify(entries)).not.toContain(secret);
  });

  it('o segredo é guardado cifrado', async () => {
    const store = new InMemoryMfaStore();
    const s = new MfaService(store, audit, { key: 'k'.repeat(32), issuer: 'Bahtech', now: () => clock });
    const { secret } = await s.beginEnroll(root);
    const raw = await store.get('superadmin');
    expect(raw!.secretEnc).not.toContain(secret);
  });
});

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { AuditLog } from '../../Audit/Domain/AuditEntry';
import { DomainError, ForbiddenError } from '../../Shared/Domain/DomainError';
import type { MfaStore } from '../Domain/Mfa';
import { Role, type Actor } from '../Domain/Role';
import { newTotpSecret, verifyTotp } from '../Domain/Totp';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const normalizeRecovery = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * MFA opcional por TOTP. Hoje oferecido ao superadmin (que vive só no .env e é o alvo mais valioso);
 * o modelo usa "subject" genérico, então estender a admins é só liberar o papel.
 */
export class MfaService {
  private readonly key: Buffer;
  private failures = new Map<string, { n: number; lockedUntil: number }>();

  constructor(
    private readonly store: MfaStore,
    private readonly audit: AuditLog,
    private readonly opts: { key: string; issuer: string; now?: () => number; maxFailures?: number; lockMinutes?: number },
  ) {
    this.key = createHash('sha256').update(`bahtech-mfa:${opts.key}`).digest();
  }

  private now() {
    return this.opts.now?.() ?? Date.now();
  }

  private guard(actor: Actor) {
    if (actor.role !== Role.SuperAdmin) throw new ForbiddenError('MFA disponível para o superadmin');
  }

  private encrypt(plain: string) {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64url')).join('.');
  }

  private decrypt(blob: string) {
    const [iv, tag, enc] = blob.split('.').map((p) => Buffer.from(p, 'base64url'));
    const d = createDecipheriv('aes-256-gcm', this.key, iv!);
    d.setAuthTag(tag!);
    return Buffer.concat([d.update(enc!), d.final()]).toString('utf8');
  }

  async isEnabled(subject: string) {
    return (await this.store.get(subject))?.enabled ?? false;
  }

  async status(actor: Actor) {
    this.guard(actor);
    const f = await this.store.get(actor.id);
    return { enabled: f?.enabled ?? false, enabledAt: f?.enabledAt?.toISOString() ?? null, recoveryCodesLeft: f?.enabled ? f.recoveryHashes.length : 0 };
  }

  /** Gera um segredo novo (ainda inativo). Se o MFA já está ativo, exige desativar antes. */
  async beginEnroll(actor: Actor) {
    this.guard(actor);
    const current = await this.store.get(actor.id);
    if (current?.enabled) throw new DomainError('MFA já está ativo', 'mfa');
    const secret = newTotpSecret();
    await this.store.save({ subject: actor.id, secretEnc: this.encrypt(secret), enabled: false, lastStep: 0, recoveryHashes: [], enabledAt: null });
    const label = encodeURIComponent(`${this.opts.issuer}:${actor.name}`).replace('%3A', ':');
    const otpauthUri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(this.opts.issuer)}&algorithm=SHA1&digits=6&period=30`;
    return { secret, otpauthUri };
  }

  async confirmEnroll(actor: Actor, code: string) {
    this.guard(actor);
    const f = await this.store.get(actor.id);
    if (!f || f.enabled) throw new DomainError('Comece o cadastro do MFA novamente', 'mfa');
    const step = verifyTotp(this.decrypt(f.secretEnc), code, this.now());
    if (step === null) throw new DomainError('Código inválido. Confira o relógio do celular e tente de novo.', 'code');
    const recoveryCodes = Array.from({ length: 10 }, () => {
      const raw = randomBytes(5).toString('hex').toUpperCase();
      return `${raw.slice(0, 5)}-${raw.slice(5)}`;
    });
    await this.store.save({ ...f, enabled: true, lastStep: step, recoveryHashes: recoveryCodes.map((c) => sha256(normalizeRecovery(c))), enabledAt: new Date(this.now()) });
    await this.log(actor, 'mfa.enabled');
    return { recoveryCodes };
  }

  async disable(actor: Actor, code: string) {
    this.guard(actor);
    if (!(await this.verify(actor.id, code))) throw new DomainError('Código inválido', 'code');
    await this.store.remove(actor.id);
    await this.log(actor, 'mfa.disabled');
  }

  /** Segundo fator do login: TOTP (uma vez por passo) ou código de recuperação (uma vez). */
  async verify(subject: string, code: string): Promise<boolean> {
    const now = this.now();
    const fail = this.failures.get(subject);
    if (fail && fail.lockedUntil > now) return false;
    const f = await this.store.get(subject);
    if (!f?.enabled) return false;
    const clean = (code ?? '').trim();
    let ok = false;
    const step = verifyTotp(this.decrypt(f.secretEnc), clean.replace(/\s/g, ''), now);
    if (step !== null && step > f.lastStep) {
      await this.store.save({ ...f, lastStep: step });
      ok = true;
    } else if (clean.length >= 10) {
      const h = sha256(normalizeRecovery(clean));
      if (f.recoveryHashes.includes(h)) {
        await this.store.save({ ...f, recoveryHashes: f.recoveryHashes.filter((x) => x !== h) });
        ok = true;
      }
    }
    if (ok) {
      this.failures.delete(subject);
      return true;
    }
    const n = (fail && fail.lockedUntil <= now && fail.lockedUntil > 0 ? 0 : fail?.n ?? 0) + 1;
    const max = this.opts.maxFailures ?? 5;
    this.failures.set(subject, n >= max ? { n: 0, lockedUntil: now + (this.opts.lockMinutes ?? 15) * 60_000 } : { n, lockedUntil: 0 });
    return false;
  }

  private async log(actor: Actor, action: string) {
    await this.audit.record({
      at: new Date(this.now()), actor, action, entityType: 'auth', entityId: actor.id,
      before: null, after: null, changes: [], reason: null, via: 'web', ip: null,
    });
  }
}

import type { MfaFactor, MfaStore } from '../Domain/Mfa';

export class InMemoryMfaStore implements MfaStore {
  private rows = new Map<string, MfaFactor>();
  async get(s: string) { const f = this.rows.get(s); return f ? { ...f, recoveryHashes: [...f.recoveryHashes] } : null; }
  async save(f: MfaFactor) { this.rows.set(f.subject, { ...f, recoveryHashes: [...f.recoveryHashes] }); }
  async remove(s: string) { this.rows.delete(s); }
}

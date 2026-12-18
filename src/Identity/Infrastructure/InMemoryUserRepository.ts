import type { EmailChange, UserRecord, UserRepository, UserUpdate } from '../Domain/User';

export class InMemoryUserRepository implements UserRepository {
  private readonly changes = new Map<string, EmailChange>();
  private rows = new Map<string, UserRecord>();
  async findById(id: string) { return this.rows.get(id) ?? null; }
  async findByEmail(e: string) { return [...this.rows.values()].find((r) => r.email.toLowerCase() === e.trim().toLowerCase()) ?? null; }
  async save(u: UserRecord) { this.rows.set(u.id, { ...u }); }
  createIfAvailable(user: UserRecord) {
    if ([...this.rows.values()].some((row) => row.email.toLowerCase() === user.email.toLowerCase())) return false;
    this.rows.set(user.id, { ...user });
    return true;
  }
  async update(id: string, changes: UserUpdate) {
    const user = this.rows.get(id);
    if (user) this.rows.set(id, { ...user, ...changes });
  }
  async markLogin(id: string, at: Date, proof: { email: string } | { issuedAt: Date }) {
    const user = this.rows.get(id);
    if (!user?.active) return false;
    if ('email' in proof ? user.email !== proof.email : user.emailChangedAt && user.emailChangedAt >= proof.issuedAt) return false;
    this.rows.set(id, { ...user, lastLoginAt: at });
    return true;
  }
  async requestEmailChange(change: EmailChange, cooldownStart: Date) {
    const pending = this.changes.get(change.userId);
    if (pending && pending.createdAt > cooldownStart) return false;
    this.changes.set(change.userId, change);
    return true;
  }
  async confirmEmailChange(id: string, hash: string, now: Date) {
    const pending = this.changes.get(id);
    const user = this.rows.get(id);
    if (!pending || pending.hash !== hash || pending.expiresAt <= now || !user?.active || user.email !== pending.oldEmail) return null;
    if ([...this.rows.values()].some((other) => other.email === pending.email)) return null;
    this.rows.set(id, { ...user, email: pending.email, emailChangedAt: now });
    this.changes.delete(id);
    return pending;
  }
  async list() { return [...this.rows.values()]; }
}

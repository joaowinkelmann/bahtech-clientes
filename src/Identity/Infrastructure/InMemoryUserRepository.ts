import type { UserRecord, UserRepository } from '../Domain/User';

export class InMemoryUserRepository implements UserRepository {
  private rows = new Map<string, UserRecord>();
  async findById(id: string) { return this.rows.get(id) ?? null; }
  async findByUsername(u: string) { return [...this.rows.values()].find((r) => r.username === u) ?? null; }
  async findByEmail(e: string) { return [...this.rows.values()].find((r) => r.email?.toLowerCase() === e.trim().toLowerCase()) ?? null; }
  async save(u: UserRecord) { this.rows.set(u.id, { ...u }); }
  createIfAvailable(user: UserRecord) {
    if ([...this.rows.values()].some((row) => row.username === user.username || (user.email && row.email === user.email))) return false;
    this.rows.set(user.id, { ...user });
    return true;
  }
  async list() { return [...this.rows.values()]; }
}

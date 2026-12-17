import type { UserRecord, UserRepository } from '../Domain/User';

export class InMemoryUserRepository implements UserRepository {
  private rows = new Map<string, UserRecord>();
  async findById(id: string) { return this.rows.get(id) ?? null; }
  async findByEmail(e: string) { return [...this.rows.values()].find((r) => r.email.toLowerCase() === e.trim().toLowerCase()) ?? null; }
  async save(u: UserRecord) { this.rows.set(u.id, { ...u }); }
  createIfAvailable(user: UserRecord) {
    if ([...this.rows.values()].some((row) => row.email.toLowerCase() === user.email.toLowerCase())) return false;
    this.rows.set(user.id, { ...user });
    return true;
  }
  async list() { return [...this.rows.values()]; }
}

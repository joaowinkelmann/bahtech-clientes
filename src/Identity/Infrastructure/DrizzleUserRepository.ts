import { eq, sql } from 'drizzle-orm';
import type { Db } from '../../Shared/Infrastructure/Database';
import { users } from '../../Shared/Infrastructure/Schema';
import type { Plan } from '../../Billing/Domain/Plan';
import type { Role } from '../Domain/Role';
import type { UserRecord, UserRepository } from '../Domain/User';

const toRecord = (r: typeof users.$inferSelect): UserRecord => ({ ...r, role: r.role as Role, plan: r.plan as Plan, trialPlan: r.trialPlan as Plan | null });

export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly db: Db) {}
  async findById(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [r] = await this.db.select().from(users).where(eq(users.id, id));
    return r ? toRecord(r) : null;
  }
  async findByUsername(u: string) {
    const [r] = await this.db.select().from(users).where(eq(users.username, u));
    return r ? toRecord(r) : null;
  }
  async findByEmail(e: string) {
    const [r] = await this.db.select().from(users).where(sql`lower(${users.email}) = lower(${e.trim()})`);
    return r ? toRecord(r) : null;
  }
  async save(u: UserRecord) {
    const row = { ...u, role: u.role as 'ADMIN' | 'MODERATOR' | 'VIEWER' };
    await this.db.insert(users).values(row).onConflictDoUpdate({ target: users.id, set: { ...row, id: undefined } });
  }
  async list() {
    return (await this.db.select().from(users)).map(toRecord);
  }
}

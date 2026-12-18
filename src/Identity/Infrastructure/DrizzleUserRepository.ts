import { and, eq, gt, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { Db } from '../../Shared/Infrastructure/Database';
import { emailChanges, magicLinks, users } from '../../Shared/Infrastructure/Schema';
import type { Plan } from '../../Billing/Domain/Plan';
import type { Role } from '../Domain/Role';
import type { EmailChange, UserRecord, UserRepository, UserUpdate } from '../Domain/User';

const toRecord = (r: typeof users.$inferSelect): UserRecord => ({ ...r, role: r.role as Role, plan: r.plan as Plan, trialPlan: r.trialPlan as Plan | null });

export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly db: Db) {}
  async findById(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [r] = await this.db.select().from(users).where(eq(users.id, id));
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
  async update(id: string, changes: UserUpdate) {
    await this.db.update(users).set(changes).where(eq(users.id, id));
  }
  async markLogin(id: string, at: Date, proof: { email: string } | { issuedAt: Date }) {
    const proofMatches = 'email' in proof
      ? eq(users.email, proof.email)
      : or(isNull(users.emailChangedAt), lt(users.emailChangedAt, proof.issuedAt));
    const [row] = await this.db.update(users).set({ lastLoginAt: at })
      .where(and(eq(users.id, id), eq(users.active, true), proofMatches)).returning({ id: users.id });
    return Boolean(row);
  }
  async requestEmailChange(change: EmailChange, cooldownStart: Date) {
    const [row] = await this.db.insert(emailChanges).values(change).onConflictDoUpdate({
      target: emailChanges.userId, set: change, setWhere: lte(emailChanges.createdAt, cooldownStart),
    }).returning({ userId: emailChanges.userId });
    return Boolean(row);
  }
  async confirmEmailChange(id: string, hash: string, now: Date) {
    try {
      return await this.db.transaction(async (tx) => {
        const match = and(eq(emailChanges.userId, id), eq(emailChanges.hash, hash), gt(emailChanges.expiresAt, now));
        const [pending] = await tx.select().from(emailChanges).where(match).for('update');
        if (!pending) return null;
        const [updated] = await tx.update(users).set({ email: pending.email, emailChangedAt: now })
          .where(and(eq(users.id, id), eq(users.email, pending.oldEmail), eq(users.active, true))).returning({ id: users.id });
        if (!updated) return null;
        await tx.delete(magicLinks).where(eq(magicLinks.userId, id));
        await tx.delete(emailChanges).where(match);
        return pending;
      });
    } catch (error) {
      const dbError = error instanceof Error && error.cause ? error.cause : error;
      if (typeof dbError === 'object' && dbError !== null && 'code' in dbError && dbError.code === '23505') return null;
      throw error;
    }
  }
  async list() {
    return (await this.db.select().from(users)).map(toRecord);
  }
}

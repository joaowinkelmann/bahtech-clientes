import { and, eq, gt, lte } from 'drizzle-orm';
import type { Db } from '../../Shared/Infrastructure/Database';
import { trialInvitations, users } from '../../Shared/Infrastructure/Schema';
import type { TrialInvitation, TrialSignupStore } from '../Domain/TrialSignup';
import type { UserRecord } from '../Domain/User';

export class DrizzleTrialSignupStore implements TrialSignupStore {
  constructor(private readonly db: Db) {}

  async invite(invitation: TrialInvitation, cooldownStart: Date) {
    await this.db.delete(trialInvitations).where(lte(trialInvitations.expiresAt, invitation.createdAt));
    const rows = await this.db.insert(trialInvitations).values(invitation).onConflictDoUpdate({
      target: trialInvitations.email,
      set: invitation,
      setWhere: lte(trialInvitations.createdAt, cooldownStart),
    }).returning({ email: trialInvitations.email });
    return rows.length > 0;
  }

  async findEmail(hash: string, now: Date) {
    const [invitation] = await this.db.select({ email: trialInvitations.email }).from(trialInvitations)
      .where(and(eq(trialInvitations.hash, hash), gt(trialInvitations.expiresAt, now)));
    return invitation?.email ?? null;
  }

  async complete(hash: string, now: Date, user: Omit<UserRecord, 'email'>) {
    return this.db.transaction(async (tx) => {
      const where = and(eq(trialInvitations.hash, hash), gt(trialInvitations.expiresAt, now));
      const [invitation] = await tx.select({ email: trialInvitations.email }).from(trialInvitations).where(where).for('update');
      if (!invitation) return null;
      const record = { ...user, email: invitation.email };
      const rows = await tx.insert(users).values({ ...record, role: 'ADMIN' }).onConflictDoNothing().returning({ id: users.id });
      if (!rows.length) return null;
      await tx.delete(trialInvitations).where(where);
      return record;
    });
  }
}

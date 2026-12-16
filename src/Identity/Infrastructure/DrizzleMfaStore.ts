import { eq } from 'drizzle-orm';
import type { Db } from '../../Shared/Infrastructure/Database';
import { mfaFactors as t } from '../../Shared/Infrastructure/Schema';
import type { MfaFactor, MfaStore } from '../Domain/Mfa';

export class DrizzleMfaStore implements MfaStore {
  constructor(private readonly db: Db) {}
  async get(subject: string): Promise<MfaFactor | null> {
    const [r] = await this.db.select().from(t).where(eq(t.subject, subject));
    return r ?? null;
  }
  async save(f: MfaFactor) {
    await this.db.insert(t).values(f).onConflictDoUpdate({ target: t.subject, set: { ...f, subject: undefined } });
  }
  async remove(subject: string) {
    await this.db.delete(t).where(eq(t.subject, subject));
  }
}

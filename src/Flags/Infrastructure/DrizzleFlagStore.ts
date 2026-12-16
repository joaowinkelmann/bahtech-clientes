import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../../Shared/Infrastructure/Database';
import { featureFlagOverrides as t } from '../../Shared/Infrastructure/Schema';
import { isFlagKey, type FlagKey, type FlagOverride, type FlagStore } from '../Domain/FeatureFlag';

export class DrizzleFlagStore implements FlagStore {
  constructor(private readonly db: Db) {}

  async list(): Promise<FlagOverride[]> {
    const rows = await this.db.select().from(t);
    return rows.filter((r) => isFlagKey(r.key)).map((r) => ({ key: r.key as FlagKey, userId: r.userId, enabled: r.enabled }));
  }

  async upsert(o: FlagOverride) {
    await this.db.transaction(async (tx) => {
      await tx.delete(t).where(and(eq(t.key, o.key), o.userId === null ? isNull(t.userId) : eq(t.userId, o.userId)));
      await tx.insert(t).values({ key: o.key, userId: o.userId, enabled: o.enabled });
    });
  }

  async remove(key: FlagKey, userId: string | null) {
    await this.db.delete(t).where(and(eq(t.key, key), userId === null ? isNull(t.userId) : eq(t.userId, userId)));
  }
}

import { and, eq, gt, lt } from 'drizzle-orm';
import type { Db } from '../../Shared/Infrastructure/Database';
import { magicLinks as t } from '../../Shared/Infrastructure/Schema';
import type { MagicLinkStore } from '../Domain/MagicLink';

export class DrizzleMagicLinkStore implements MagicLinkStore {
  constructor(private readonly db: Db) {}
  async create(hash: string, userId: string, expiresAt: Date, createdAt: Date) {
    // Faxina oportunista dos vencidos.
    await this.db.delete(t).where(lt(t.expiresAt, createdAt));
    await this.db.insert(t).values({ hash, userId, expiresAt, createdAt });
  }
  async consume(hash: string, now: Date) {
    const [r] = await this.db.delete(t).where(and(eq(t.hash, hash), gt(t.expiresAt, now))).returning({ userId: t.userId, createdAt: t.createdAt });
    if (!r) await this.db.delete(t).where(eq(t.hash, hash));
    return r ?? null;
  }
}

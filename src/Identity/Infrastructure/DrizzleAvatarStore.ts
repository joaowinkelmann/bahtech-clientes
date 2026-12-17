import { eq } from 'drizzle-orm';
import type { Db } from '../../Shared/Infrastructure/Database';
import { userAvatars as t } from '../../Shared/Infrastructure/Schema';
import type { Avatar, AvatarStore, AvatarType } from '../Domain/Avatar';

export class DrizzleAvatarStore implements AvatarStore {
  constructor(private readonly db: Db) {}
  async get(subject: string): Promise<Avatar | null> {
    const [r] = await this.db.select().from(t).where(eq(t.subject, subject));
    return r ? { ...r, contentType: r.contentType as AvatarType } : null;
  }
  async version(subject: string) {
    const [r] = await this.db.select({ v: t.updatedAt }).from(t).where(eq(t.subject, subject));
    return r?.v ?? null;
  }
  async save(a: Avatar) {
    await this.db.insert(t).values(a).onConflictDoUpdate({ target: t.subject, set: { contentType: a.contentType, bytes: a.bytes, updatedAt: a.updatedAt } });
  }
  async remove(subject: string) {
    await this.db.delete(t).where(eq(t.subject, subject));
  }
}

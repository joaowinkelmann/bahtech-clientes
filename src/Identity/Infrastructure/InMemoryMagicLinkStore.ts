import type { MagicLinkStore } from '../Domain/MagicLink';

export class InMemoryMagicLinkStore implements MagicLinkStore {
  private rows = new Map<string, { userId: string; expiresAt: Date }>();
  async create(hash: string, userId: string, expiresAt: Date) { this.rows.set(hash, { userId, expiresAt }); }
  async consume(hash: string, now: Date) {
    const r = this.rows.get(hash);
    this.rows.delete(hash);
    return r && r.expiresAt > now ? r.userId : null;
  }
}

import { desc, eq, lt } from 'drizzle-orm';
import type { Db } from '../../Shared/Infrastructure/Database';
import { accessKeys, oauthClients, oauthCodes, oauthPending } from '../../Shared/Infrastructure/Schema';
import type { AccessKey, AccessStore, AuthorizationCode, OAuthClient, PendingAuthorization, Scope } from '../Domain/Access';

const toKey = (r: typeof accessKeys.$inferSelect): AccessKey => ({ ...r, kind: r.kind as AccessKey['kind'], scopes: r.scopes as Scope[] });

export class DrizzleAccessStore implements AccessStore {
  constructor(private readonly db: Db) {}
  async saveClient(c: OAuthClient) { await this.db.insert(oauthClients).values(c); }
  async getClient(id: string) { const [r] = await this.db.select().from(oauthClients).where(eq(oauthClients.clientId, id)); return r ?? null; }
  async savePending(p: PendingAuthorization) {
    // limpeza oportunista dos pedidos vencidos
    await this.db.delete(oauthPending).where(lt(oauthPending.expiresAt, new Date()));
    await this.db.insert(oauthPending).values(p);
  }
  async getPending(id: string) { const [r] = await this.db.select().from(oauthPending).where(eq(oauthPending.id, id)); return r ? { ...r, scopes: r.scopes as Scope[] } : null; }
  async deletePending(id: string) { await this.db.delete(oauthPending).where(eq(oauthPending.id, id)); }
  async saveCode(c: AuthorizationCode) { await this.db.insert(oauthCodes).values(c); }
  async takeCode(hash: string) {
    // DELETE … RETURNING: atômico, duas trocas simultâneas do mesmo código não passam.
    const [r] = await this.db.delete(oauthCodes).where(eq(oauthCodes.hash, hash)).returning();
    return r ? { ...r, scopes: r.scopes as Scope[] } : null;
  }
  async saveKey(k: AccessKey) { await this.db.insert(accessKeys).values(k).onConflictDoUpdate({ target: accessKeys.id, set: { ...k, id: undefined } }); }
  async getKey(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [r] = await this.db.select().from(accessKeys).where(eq(accessKeys.id, id));
    return r ? toKey(r) : null;
  }
  async findByAccessHash(h: string) { const [r] = await this.db.select().from(accessKeys).where(eq(accessKeys.accessHash, h)); return r ? toKey(r) : null; }
  async findByRefreshHash(h: string) { const [r] = await this.db.select().from(accessKeys).where(eq(accessKeys.refreshHash, h)); return r ? toKey(r) : null; }
  async listByUser(u: string) { return (await this.db.select().from(accessKeys).where(eq(accessKeys.userId, u)).orderBy(desc(accessKeys.createdAt))).map(toKey); }
}

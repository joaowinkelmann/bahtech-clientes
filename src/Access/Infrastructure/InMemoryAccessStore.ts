import type { AccessKey, AccessStore, AuthorizationCode, OAuthClient, PendingAuthorization } from '../Domain/Access';

export class InMemoryAccessStore implements AccessStore {
  private clients = new Map<string, OAuthClient>();
  private pending = new Map<string, PendingAuthorization>();
  private codes = new Map<string, AuthorizationCode>();
  private keys = new Map<string, AccessKey>();
  async saveClient(c: OAuthClient) { this.clients.set(c.clientId, { ...c }); }
  async getClient(id: string) { return this.clients.get(id) ?? null; }
  async savePending(p: PendingAuthorization) { this.pending.set(p.id, { ...p }); }
  async getPending(id: string) { return this.pending.get(id) ?? null; }
  async deletePending(id: string) { this.pending.delete(id); }
  async saveCode(c: AuthorizationCode) { this.codes.set(c.hash, { ...c }); }
  async takeCode(hash: string) { const c = this.codes.get(hash) ?? null; this.codes.delete(hash); return c; }
  async saveKey(k: AccessKey) { this.keys.set(k.id, { ...k, scopes: [...k.scopes] }); }
  async getKey(id: string) { return this.keys.get(id) ?? null; }
  async findByAccessHash(h: string) { return [...this.keys.values()].find((k) => k.accessHash === h) ?? null; }
  async findByRefreshHash(h: string) { return [...this.keys.values()].find((k) => k.refreshHash === h) ?? null; }
  async listByUser(u: string) { return [...this.keys.values()].filter((k) => k.userId === u).sort((a, b) => +b.createdAt - +a.createdAt); }
}

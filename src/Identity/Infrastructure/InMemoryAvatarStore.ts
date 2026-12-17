import type { Avatar, AvatarStore } from '../Domain/Avatar';

export class InMemoryAvatarStore implements AvatarStore {
  private rows = new Map<string, Avatar>();
  async get(s: string) { return this.rows.get(s) ?? null; }
  async version(s: string) { return this.rows.get(s)?.updatedAt ?? null; }
  async save(a: Avatar) { this.rows.set(a.subject, { ...a, bytes: new Uint8Array(a.bytes) }); }
  async remove(s: string) { this.rows.delete(s); }
}

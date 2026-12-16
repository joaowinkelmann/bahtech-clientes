import type { AuditEntry, AuditFilter, AuditLog } from '../Domain/AuditEntry';

export class InMemoryAuditLog implements AuditLog {
  private entries: AuditEntry[] = [];
  private seq = 0;

  async record(entry: Omit<AuditEntry, 'id'>) {
    this.entries.push({ ...entry, id: String(++this.seq) });
  }

  async list(f: AuditFilter) {
    return this.entries
      .filter((e) => (!f.entityId || e.entityId === f.entityId) && (!f.entityType || e.entityType === f.entityType))
      .filter((e) => !f.actorId || e.actor.id === f.actorId)
      .slice(-(f.limit ?? 200));
  }

  async redact(entityType: string, entityId: string) {
    for (const e of this.entries) {
      if (e.entityType === entityType && e.entityId === entityId) {
        e.before = null;
        e.after = null;
      }
    }
  }
}

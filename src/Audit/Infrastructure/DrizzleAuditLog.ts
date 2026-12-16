import { and, desc, eq, type SQL } from 'drizzle-orm';
import type { Db } from '../../Shared/Infrastructure/Database';
import { auditLog } from '../../Shared/Infrastructure/Schema';
import type { Role } from '../../Identity/Domain/Role';
import type { AuditEntry, AuditFilter, AuditLog } from '../Domain/AuditEntry';

export class DrizzleAuditLog implements AuditLog {
  constructor(private readonly db: Db) {}

  async record(e: Omit<AuditEntry, 'id'>) {
    await this.db.insert(auditLog).values({
      at: e.at,
      actorId: e.actor.id,
      actorName: e.actor.name.slice(0, 80),
      actorRole: e.actor.role,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId.slice(0, 64),
      before: e.before,
      after: e.after,
      changes: e.changes,
      reason: e.reason,
      via: e.via,
      ip: e.ip,
    });
  }

  async list(f: AuditFilter): Promise<AuditEntry[]> {
    const w: SQL[] = [];
    if (f.entityId) w.push(eq(auditLog.entityId, f.entityId));
    if (f.entityType) w.push(eq(auditLog.entityType, f.entityType));
    if (f.actorId) w.push(eq(auditLog.actorId, f.actorId));
    const rows = await this.db
      .select()
      .from(auditLog)
      .where(w.length ? and(...w) : undefined)
      .orderBy(desc(auditLog.id))
      .limit(Math.min(f.limit ?? 200, 500));
    return rows.reverse().map((r) => ({
      id: String(r.id),
      at: r.at,
      actor: { id: r.actorId, name: r.actorName, role: r.actorRole as Role },
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      before: r.before ?? null,
      after: r.after ?? null,
      changes: r.changes,
      reason: r.reason,
      via: r.via as AuditEntry['via'],
      ip: r.ip,
    }));
  }

  async redact(entityType: string, entityId: string) {
    await this.db
      .update(auditLog)
      .set({ before: null, after: null })
      .where(and(eq(auditLog.entityType, entityType), eq(auditLog.entityId, entityId)));
  }
}

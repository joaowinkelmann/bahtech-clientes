import type { Actor } from '../../Identity/Domain/Role';

export type AuditChannel = 'web' | 'api' | 'mcp' | 'system';

export interface AuditEntry {
  id: string;
  at: Date;
  actor: Actor;
  action: string;
  entityType: string;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  changes: string[];
  reason: string | null;
  via: AuditChannel;
  ip: string | null;
}

export interface AuditFilter {
  entityId?: string;
  entityType?: string;
  actorId?: string;
  limit?: number;
}

/** Porta: log de auditoria append-only. */
export interface AuditLog {
  record(entry: Omit<AuditEntry, 'id'>): Promise<void>;
  list(filter: AuditFilter): Promise<AuditEntry[]>;
  /** Para LGPD: remove dados pessoais de before/after mantendo o rastro de quem fez o quê. */
  redact(entityType: string, entityId: string): Promise<void>;
}

export function diff(before: Record<string, unknown> | null, after: Record<string, unknown> | null): string[] {
  if (!before || !after) return [];
  const ignore = new Set(['updatedAt', 'createdAt']);
  return Object.keys(after).filter((k) => !ignore.has(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]));
}

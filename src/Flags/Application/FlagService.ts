import type { AuditLog } from '../../Audit/Domain/AuditEntry';
import { Role, type Actor } from '../../Identity/Domain/Role';
import { authorize } from '../../Shared/Domain/Authorize';
import { DomainError } from '../../Shared/Domain/DomainError';
import { FLAG_KEYS, FLAGS, isFlagKey, resolveFlags, type FlagKey, type FlagStore } from '../Domain/FeatureFlag';

export class FlagService {
  constructor(private readonly store: FlagStore, private readonly audit: AuditLog) {}

  async evaluate(actor: Actor): Promise<Record<FlagKey, boolean>> {
    if (actor.role === Role.SuperAdmin) return Object.fromEntries(FLAG_KEYS.map((k) => [k, true])) as Record<FlagKey, boolean>;
    return resolveFlags(actor.id, await this.store.list());
  }

  async isEnabled(actor: Actor, key: FlagKey) {
    return (await this.evaluate(actor))[key];
  }

  async list(actor: Actor) {
    authorize(actor, 'flags:manage');
    const overrides = await this.store.list();
    return FLAG_KEYS.map((key) => ({
      key,
      description: FLAGS[key].description,
      defaultEnabled: FLAGS[key].defaultEnabled,
      overrides: overrides.filter((o) => o.key === key).map(({ userId, enabled }) => ({ userId, enabled })),
    }));
  }

  /** enabled = null remove o override. userId = null é o override global. */
  async set(actor: Actor, key: FlagKey, userId: string | null, enabled: boolean | null) {
    authorize(actor, 'flags:manage');
    if (!isFlagKey(key)) throw new DomainError('Feature flag desconhecida', 'key');
    const before = (await this.store.list()).find((o) => o.key === key && o.userId === userId) ?? null;
    if (enabled === null) await this.store.remove(key, userId);
    else await this.store.upsert({ key, userId, enabled });
    await this.audit.record({
      at: new Date(),
      actor,
      action: enabled === null ? 'flag.cleared' : 'flag.set',
      entityType: 'flag',
      entityId: key,
      before: before && { scope: before.userId ?? 'global', enabled: before.enabled },
      after: enabled === null ? null : { scope: userId ?? 'global', enabled },
      changes: [],
      reason: null,
      via: 'web',
      ip: null,
    });
  }
}

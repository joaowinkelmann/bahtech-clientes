import { OpenFeature, type Client, type Provider } from '@openfeature/server-sdk';
import type { AuditLog } from '../../Audit/Domain/AuditEntry';
import { Role, type Actor } from '../../Identity/Domain/Role';
import { authorize } from '../../Shared/Domain/Authorize';
import { DomainError } from '../../Shared/Domain/DomainError';
import { FLAG_KEYS, FLAGS, isFlagKey, type FlagKey, type FlagStore } from '../Domain/FeatureFlag';
import { DatabaseFlagProvider } from '../Infrastructure/DatabaseFlagProvider';

/**
 * Avaliação via OpenFeature (padrão CNCF). O provider é plugável:
 *  - "database" (padrão): overrides editáveis no console do superadmin;
 *  - qualquer provider OpenFeature (flagd, Unleash, LaunchDarkly…): flags gerenciadas fora, console só leitura.
 */
export class FlagService {
  private readonly client: Client;
  private readonly ready: Promise<void>;
  readonly providerName: string;
  readonly editable: boolean;

  constructor(
    private readonly store: FlagStore,
    private readonly audit: AuditLog,
    provider: Provider = new DatabaseFlagProvider(store),
  ) {
    // Domínio próprio por instância: testes e múltiplos containers não disputam o singleton global.
    const domain = `bahtech-${crypto.randomUUID()}`;
    this.ready = OpenFeature.setProviderAndWait(domain, provider);
    this.client = OpenFeature.getClient(domain);
    this.providerName = provider.metadata.name;
    this.editable = provider instanceof DatabaseFlagProvider;
  }

  async evaluate(actor: Actor): Promise<Record<FlagKey, boolean>> {
    if (actor.role === Role.SuperAdmin) return Object.fromEntries(FLAG_KEYS.map((k) => [k, true])) as Record<FlagKey, boolean>;
    await this.ready;
    const ctx = { targetingKey: actor.id, role: actor.role, plan: actor.plan ?? 'FREE' };
    const values = await Promise.all(FLAG_KEYS.map((k) => this.client.getBooleanValue(k, FLAGS[k].defaultEnabled, ctx)));
    return Object.fromEntries(FLAG_KEYS.map((k, i) => [k, values[i]])) as Record<FlagKey, boolean>;
  }

  async isEnabled(actor: Actor, key: FlagKey) {
    return (await this.evaluate(actor))[key];
  }

  async list(actor: Actor) {
    authorize(actor, 'flags:manage');
    const overrides = this.editable ? await this.store.list() : [];
    return FLAG_KEYS.map((key) => ({
      key,
      description: FLAGS[key].description,
      defaultEnabled: FLAGS[key].defaultEnabled,
      minPlan: FLAGS[key].minPlan as string | null,
      provider: this.providerName,
      editable: this.editable,
      overrides: overrides.filter((o) => o.key === key).map(({ userId, enabled }) => ({ userId, enabled })),
    }));
  }

  /** enabled = null remove o override. userId = null é o override global. */
  async set(actor: Actor, key: FlagKey, userId: string | null, enabled: boolean | null) {
    authorize(actor, 'flags:manage');
    if (!isFlagKey(key)) throw new DomainError('Feature flag desconhecida', 'key');
    if (!this.editable) throw new DomainError(`Flags gerenciadas externamente (${this.providerName})`, 'provider');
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

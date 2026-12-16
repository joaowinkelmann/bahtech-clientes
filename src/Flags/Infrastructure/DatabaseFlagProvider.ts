import type { EvaluationContext, JsonValue, Provider, ResolutionDetails } from '@openfeature/server-sdk';
import { ErrorCode, StandardResolutionReasons } from '@openfeature/server-sdk';
import { FLAGS, isFlagKey, type FlagStore } from '../Domain/FeatureFlag';

/**
 * Provider OpenFeature apoiado no nosso banco: o catálogo vem do código e os overrides
 * (global e por usuário, editados no console) vêm do FlagStore. `targetingKey` = id do usuário.
 */
export class DatabaseFlagProvider implements Provider {
  readonly metadata = { name: 'bahtech-database' } as const;
  readonly runsOn = 'server' as const;

  constructor(private readonly store: FlagStore) {}

  async resolveBooleanEvaluation(flagKey: string, defaultValue: boolean, ctx: EvaluationContext): Promise<ResolutionDetails<boolean>> {
    if (!isFlagKey(flagKey)) return { value: defaultValue, reason: StandardResolutionReasons.ERROR, errorCode: ErrorCode.FLAG_NOT_FOUND };
    const overrides = (await this.store.list()).filter((o) => o.key === flagKey);
    const mine = ctx.targetingKey ? overrides.find((o) => o.userId === ctx.targetingKey) : undefined;
    if (mine) return { value: mine.enabled, reason: StandardResolutionReasons.TARGETING_MATCH, variant: mine.enabled ? 'on' : 'off' };
    const global = overrides.find((o) => o.userId === null);
    if (global) return { value: global.enabled, reason: StandardResolutionReasons.STATIC, variant: global.enabled ? 'on' : 'off' };
    const def = FLAGS[flagKey].defaultEnabled;
    return { value: def, reason: StandardResolutionReasons.DEFAULT, variant: def ? 'on' : 'off' };
  }

  // O catálogo só tem flags booleanas.
  private unsupported<T>(defaultValue: T): Promise<ResolutionDetails<T>> {
    return Promise.resolve({ value: defaultValue, reason: StandardResolutionReasons.ERROR, errorCode: ErrorCode.TYPE_MISMATCH });
  }
  resolveStringEvaluation(_: string, d: string) { return this.unsupported(d); }
  resolveNumberEvaluation(_: string, d: number) { return this.unsupported(d); }
  resolveObjectEvaluation<T extends JsonValue>(_: string, d: T) { return this.unsupported(d); }
}

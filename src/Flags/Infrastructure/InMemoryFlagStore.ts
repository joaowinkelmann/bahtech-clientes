import type { FlagKey, FlagOverride, FlagRollout, FlagStore } from '../Domain/FeatureFlag';

export class InMemoryFlagStore implements FlagStore {
  private rows: FlagOverride[] = [];
  private rolls = new Map<FlagKey, FlagRollout>();
  async rollouts() { return [...this.rolls.values()].map((r) => ({ ...r })); }
  async saveRollout(r: FlagRollout) { this.rolls.set(r.key, { ...r }); }
  async list() { return this.rows.map((r) => ({ ...r })); }
  async upsert(o: FlagOverride) {
    await this.remove(o.key, o.userId);
    this.rows.push({ ...o });
  }
  async remove(key: FlagKey, userId: string | null) {
    this.rows = this.rows.filter((r) => !(r.key === key && r.userId === userId));
  }
}

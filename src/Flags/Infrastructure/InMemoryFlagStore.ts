import type { FlagKey, FlagOverride, FlagStore } from '../Domain/FeatureFlag';

export class InMemoryFlagStore implements FlagStore {
  private rows: FlagOverride[] = [];
  async list() { return this.rows.map((r) => ({ ...r })); }
  async upsert(o: FlagOverride) {
    await this.remove(o.key, o.userId);
    this.rows.push({ ...o });
  }
  async remove(key: FlagKey, userId: string | null) {
    this.rows = this.rows.filter((r) => !(r.key === key && r.userId === userId));
  }
}

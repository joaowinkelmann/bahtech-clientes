import { and, desc, eq, gte, lt, ne } from 'drizzle-orm';
import type { Db } from '../../Shared/Infrastructure/Database';
import { billingSettings, payments } from '../../Shared/Infrastructure/Schema';
import { DEFAULT_SETTINGS, validateSettings, type BillingRepository, type BillingSettings, type PaidPlan, type Payment } from '../Domain/Billing';

const toPayment = (r: typeof payments.$inferSelect): Payment => ({
  ...r,
  plan: r.plan as PaidPlan,
  method: r.method as Payment['method'],
});

export class DrizzleBillingRepository implements BillingRepository {
  constructor(private readonly db: Db) {}

  async getSettings(): Promise<BillingSettings> {
    const [r] = await this.db.select().from(billingSettings).where(eq(billingSettings.id, 1));
    if (!r) return structuredClone(DEFAULT_SETTINGS);
    const s = r.settings as Partial<BillingSettings>;
    try {
      return validateSettings({ trial: { ...DEFAULT_SETTINGS.trial, ...s.trial }, prices: { ...DEFAULT_SETTINGS.prices, ...s.prices } });
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  async saveSettings(s: BillingSettings) {
    await this.db.insert(billingSettings).values({ id: 1, settings: s, updatedAt: new Date() })
      .onConflictDoUpdate({ target: billingSettings.id, set: { settings: s, updatedAt: new Date() } });
  }

  async savePayment(p: Payment) {
    await this.db.insert(payments).values(p).onConflictDoUpdate({ target: payments.id, set: { ...p, id: undefined } });
  }

  async findPayment(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [r] = await this.db.select().from(payments).where(eq(payments.id, id));
    return r ? toPayment(r) : null;
  }

  async findPaymentByOrder(orderId: string) {
    const [r] = await this.db.select().from(payments).where(eq(payments.providerOrderId, orderId));
    return r ? toPayment(r) : null;
  }

  async listPayments(limit: number) {
    return (await this.db.select().from(payments).orderBy(desc(payments.createdAt)).limit(limit)).map(toPayment);
  }

  async listApprovedPayments(start: Date, end: Date) {
    const rows = await this.db.select({ approvedAt: payments.approvedAt, amountCents: payments.amountCents })
      .from(payments).where(and(eq(payments.status, 'approved'), ne(payments.provider, 'fake'), gte(payments.approvedAt, start), lt(payments.approvedAt, end)));
    return rows.flatMap(({ approvedAt, amountCents }) => approvedAt ? [{ approvedAt, amountCents }] : []);
  }

}

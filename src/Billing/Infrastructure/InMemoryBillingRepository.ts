import { DEFAULT_SETTINGS, type BillingRepository, type BillingSettings, type Payment } from '../Domain/Billing';

export class InMemoryBillingRepository implements BillingRepository {
  private settings: BillingSettings = structuredClone(DEFAULT_SETTINGS);
  private payments = new Map<string, Payment>();
  async getSettings() { return structuredClone(this.settings); }
  async saveSettings(s: BillingSettings) { this.settings = structuredClone(s); }
  async savePayment(p: Payment) { this.payments.set(p.id, { ...p }); }
  async findPayment(id: string) { return this.payments.get(id) ?? null; }
  async findPaymentByOrder(o: string) { return [...this.payments.values()].find((p) => p.providerOrderId === o) ?? null; }
  async listPayments(limit: number) { return [...this.payments.values()].sort((a, b) => +b.createdAt - +a.createdAt).slice(0, limit); }
  async listApprovedPayments(start: Date, end: Date) {
    return [...this.payments.values()].flatMap(({ status, provider, approvedAt, amountCents }) =>
      status === 'approved' && provider !== 'fake' && approvedAt && approvedAt >= start && approvedAt < end
        ? [{ approvedAt, amountCents }]
        : [],
    );
  }
}

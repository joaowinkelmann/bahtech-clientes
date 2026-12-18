import type { AuditLog } from '../../Audit/Domain/AuditEntry';
import { Role, type Actor } from '../../Identity/Domain/Role';
import type { UserRepository } from '../../Identity/Domain/User';
import { authorize } from '../../Shared/Domain/Authorize';
import { DomainError, ForbiddenError, NotFoundError } from '../../Shared/Domain/DomainError';
import { validateSettings, type BillingRepository, type BillingSettings, type PaidPlan, type Payment, type PaymentGateway, type PaymentMethod } from '../Domain/Billing';
import { effectivePlan, maxPlan, Plan, planAbove } from '../Domain/Plan';

export interface CheckoutInput {
  plan: Plan;
  method: PaymentMethod;
  payerEmail: string;
  card?: { token: string; paymentMethodId: string; installments: number; paymentTypeId?: string };
}

export class BillingService {
  constructor(
    private readonly repo: BillingRepository,
    private readonly users: UserRepository,
    private readonly gateway: PaymentGateway,
    private readonly audit: AuditLog,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get provider() {
    return { name: this.gateway.name, publicKey: this.gateway.publicKey };
  }

  // ---------- Painel do superadmin ----------

  async settings(actor: Actor) {
    authorize(actor, 'plans:manage');
    return this.repo.getSettings();
  }

  async updateSettings(actor: Actor, patch: Partial<BillingSettings>) {
    authorize(actor, 'plans:manage');
    const before = await this.repo.getSettings();
    const next = validateSettings({ trial: { ...before.trial, ...patch.trial }, prices: { ...before.prices, ...patch.prices } });
    await this.repo.saveSettings(next);
    await this.log(actor, 'billing.settings_changed', 'settings', { ...before }, next);
    return next;
  }

  async payments(actor: Actor, limit = 50) {
    authorize(actor, 'plans:manage');
    return this.repo.listPayments(limit);
  }

  async cashFlow(actor: Actor, month: string) {
    authorize(actor, 'plans:manage');
    if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) throw new DomainError('Informe o mês no formato AAAA-MM', 'month');
    const start = new Date(`${month}-01T00:00:00.000Z`);
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1);
    const approved = await this.repo.listApprovedPayments(start, end);
    const byDay = new Map<string, { day: string; receivedCents: number; payments: number }>();
    let receivedCents = 0;
    for (const payment of approved) {
      const day = payment.approvedAt.toISOString().slice(0, 10);
      const entry = byDay.get(day) ?? { day, receivedCents: 0, payments: 0 };
      entry.receivedCents += payment.amountCents;
      entry.payments++;
      byDay.set(day, entry);
      receivedCents += payment.amountCents;
    }
    await this.log(actor, 'billing.cash_flow_viewed', month, null, null);
    return { month, receivedCents, payments: approved.length, days: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)) };
  }

  /** Política aplicada na criação de contas pelo superadmin. */
  async signupTrial(): Promise<{ plan: PaidPlan; endsAt: Date } | null> {
    const s = await this.repo.getSettings();
    return s.trial.enabled ? { plan: s.trial.plan, endsAt: new Date(this.now().getTime() + s.trial.days * 86_400_000) } : null;
  }

  async publicTrial() {
    const { trial } = await this.repo.getSettings();
    return trial.enabled ? trial : null;
  }

  async grantTrial(actor: Actor, accountId: string, plan: Plan, days: number) {
    authorize(actor, 'plans:manage');
    if (!planAbove(plan, Plan.Free) || !Number.isInteger(days) || days < 1 || days > 90) throw new DomainError('Trial inválido', 'trial');
    const endsAt = new Date(this.now().getTime() + days * 86_400_000);
    await this.updateAccount(accountId, (u) => ({ ...u, trialPlan: plan, trialEndsAt: endsAt }));
    await this.log(actor, 'billing.trial_granted', accountId, null, { plan, days, endsAt: endsAt.toISOString() });
  }

  // ---------- Conta (admin) ----------

  async overview(actor: Actor) {
    const s = await this.repo.getSettings();
    const u = actor.role === Role.SuperAdmin ? null : await this.users.findById(actor.id);
    return {
      provider: this.gateway.name,
      publicKey: this.gateway.publicKey,
      prices: s.prices,
      plan: u?.plan ?? Plan.Enterprise,
      effectivePlan: u ? effectivePlan(u, this.now()) : Plan.Enterprise,
      trial: u?.trialPlan && u.trialEndsAt && u.trialEndsAt > this.now() ? { plan: u.trialPlan, endsAt: u.trialEndsAt.toISOString() } : null,
      canPurchase: actor.role === Role.Admin,
    };
  }

  async checkout(actor: Actor, input: CheckoutInput) {
    if (actor.role !== Role.Admin) throw new ForbiddenError('Só o administrador da conta pode contratar planos');
    const account = await this.users.findById(actor.id);
    if (!account) throw new NotFoundError('Conta não encontrada');
    if (input.plan !== Plan.Pro && input.plan !== Plan.Enterprise) throw new DomainError('Escolha um plano pago', 'plan');
    if (!planAbove(input.plan, account.plan)) throw new DomainError('Sua conta já tem este plano ou superior', 'plan');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.payerEmail ?? '')) throw new DomainError('E-mail de cobrança inválido', 'payerEmail');
    if (input.method === 'card' && !input.card?.token) throw new DomainError('Dados do cartão ausentes', 'card');

    // O valor sai SEMPRE da configuração do servidor, nunca do navegador.
    const settings = await this.repo.getSettings();
    const plan = input.plan as PaidPlan;
    const id = crypto.randomUUID();
    const order = await this.gateway.createOrder({
      idempotencyKey: id,
      externalReference: id,
      amountCents: settings.prices[plan],
      description: `Plano ${plan} (mensal)`,
      payerEmail: input.payerEmail,
      method: input.method,
      card: input.card,
    });
    const now = this.now();
    const payment: Payment = {
      id,
      accountId: account.id,
      plan,
      amountCents: settings.prices[plan],
      method: input.method,
      status: 'pending',
      statusDetail: order.statusDetail,
      provider: this.gateway.name,
      providerOrderId: order.orderId,
      createdAt: now,
      updatedAt: now,
      approvedAt: null,
    };
    await this.repo.savePayment(payment);
    await this.log(actor, 'billing.checkout_started', account.id, null, { paymentId: id, plan, method: input.method, amountCents: payment.amountCents });
    const settled = await this.applyStatus(payment, order.status, order.statusDetail);
    return {
      paymentId: id,
      providerOrderId: order.orderId,
      status: settled.status,
      statusDetail: settled.statusDetail,
      pix: order.pix,
      challengeUrl: order.challengeUrl ?? null,
    };
  }

  /** Polling da tela enquanto o Pix não é pago. Reconsulta o provedor: não confia no cliente. */
  async findOwnPayment(actor: Actor, paymentId: string): Promise<Payment> {
    const p = await this.repo.findPayment(paymentId);
    if (!p || (p.accountId !== actor.id && actor.role !== Role.SuperAdmin)) throw new NotFoundError('Pagamento não encontrado');
    return p;
  }

  async paymentStatus(actor: Actor, paymentId: string) {
    const p = await this.findOwnPayment(actor, paymentId);
    if (p.status === 'pending') await this.handleNotification(p.providerOrderId);
    const fresh = (await this.repo.findPayment(paymentId))!;
    return { paymentId, status: fresh.status, statusDetail: fresh.statusDetail };
  }

  /**
   * Webhook (já autenticado pela assinatura): o corpo só diz QUAL pedido mudou.
   * O estado verdadeiro é sempre relido na API do provedor. Idempotente.
   */
  async handleNotification(providerOrderId: string): Promise<void> {
    const payment = await this.repo.findPaymentByOrder(providerOrderId);
    if (!payment || payment.status !== 'pending') return;
    const order = await this.gateway.getOrder(providerOrderId);
    if (!order) return;
    await this.applyStatus(payment, order.status, order.statusDetail);
  }

  private async applyStatus(payment: Payment, status: Payment['status'], detail: string | null): Promise<Payment> {
    if (payment.status !== 'pending' || status === 'pending') {
      if (detail !== payment.statusDetail && payment.status === 'pending') {
        payment = { ...payment, statusDetail: detail, updatedAt: this.now() };
        await this.repo.savePayment(payment);
      }
      return payment;
    }
    const now = this.now();
    const next: Payment = { ...payment, status, statusDetail: detail, updatedAt: now, approvedAt: status === 'approved' ? now : null };
    await this.repo.savePayment(next);
    const system: Actor = { id: 'billing', name: `pagamento ${payment.provider}`, role: Role.SuperAdmin };
    if (status === 'approved') {
      let from: Plan = Plan.Free;
      await this.updateAccount(payment.accountId, (u) => {
        from = u.plan;
        return { ...u, plan: maxPlan(u.plan, payment.plan) };
      });
      await this.log(system, 'billing.upgraded', payment.accountId, { plan: from }, { plan: payment.plan, paymentId: payment.id });
    } else {
      await this.log(system, `billing.payment_${status}`, payment.accountId, null, { paymentId: payment.id, detail });
    }
    return next;
  }

  /** Aplica a mudança na conta e em todos os usuários que ela criou. */
  private async updateAccount(accountId: string, fn: (u: import('../../Identity/Domain/User').UserRecord) => import('../../Identity/Domain/User').UserRecord) {
    const all = await this.users.list();
    const account = all.find((u) => u.id === accountId);
    if (!account) throw new NotFoundError('Conta não encontrada');
    const updated = fn(account);
    for (const u of [account, ...all.filter((x) => x.createdBy === accountId)]) {
      await this.users.update(u.id, { plan: updated.plan, trialPlan: updated.trialPlan, trialEndsAt: updated.trialEndsAt });
    }
  }

  private async log(actor: Actor, action: string, entityId: string, before: Record<string, unknown> | null, after: Record<string, unknown> | object | null) {
    await this.audit.record({
      at: this.now(), actor, action, entityType: 'billing', entityId,
      before, after: after as Record<string, unknown> | null, changes: [], reason: null, via: 'web', ip: null,
    });
  }
}

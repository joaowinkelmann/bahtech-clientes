import { DomainError } from '../../Shared/Domain/DomainError';
import { Plan, isPlan, planAbove } from './Plan';

export type PaidPlan = Exclude<Plan, 'FREE'>;

export interface BillingSettings {
  trial: { enabled: boolean; days: number; plan: PaidPlan };
  /** Preço mensal em centavos (BRL). */
  prices: Record<PaidPlan, number>;
}

export const DEFAULT_SETTINGS: BillingSettings = {
  trial: { enabled: false, days: 14, plan: 'PRO' },
  prices: { PRO: 4990, ENTERPRISE: 19990 },
};

export function validateSettings(s: BillingSettings): BillingSettings {
  const { trial, prices } = s;
  if (!Number.isInteger(trial.days) || trial.days < 1 || trial.days > 90) throw new DomainError('O trial deve ter entre 1 e 90 dias', 'trial.days');
  if (!isPlan(trial.plan) || !planAbove(trial.plan, Plan.Free)) throw new DomainError('O trial precisa ser de um plano pago', 'trial.plan');
  for (const p of ['PRO', 'ENTERPRISE'] as const) {
    if (!Number.isInteger(prices[p]) || prices[p] < 100 || prices[p] > 10_000_000) throw new DomainError('Preço inválido (mínimo R$ 1,00)', `prices.${p}`);
  }
  if (prices.ENTERPRISE <= prices.PRO) throw new DomainError('Enterprise deve custar mais que Pro', 'prices.ENTERPRISE');
  return s;
}

export type PaymentStatus = 'pending' | 'approved' | 'rejected' | 'expired';
export type PaymentMethod = 'pix' | 'card';

export interface Payment {
  id: string;
  accountId: string;
  plan: PaidPlan;
  amountCents: number;
  method: PaymentMethod;
  status: PaymentStatus;
  statusDetail: string | null;
  provider: string;
  providerOrderId: string;
  createdAt: Date;
  updatedAt: Date;
  approvedAt: Date | null;
}

export interface BillingRepository {
  getSettings(): Promise<BillingSettings>;
  saveSettings(s: BillingSettings): Promise<void>;
  savePayment(p: Payment): Promise<void>;
  findPaymentByOrder(providerOrderId: string): Promise<Payment | null>;
  findPayment(id: string): Promise<Payment | null>;
  listPayments(limit: number): Promise<Payment[]>;
  listApprovedPayments(start: Date, end: Date): Promise<{ approvedAt: Date; amountCents: number }[]>;
}

/** Porta do provedor de pagamento (Mercado Pago em produção, fake em dev/testes). */
export interface GatewayOrderInput {
  idempotencyKey: string;
  externalReference: string;
  amountCents: number;
  description: string;
  payerEmail: string;
  method: PaymentMethod;
  card?: { token: string; paymentMethodId: string; installments: number; paymentTypeId?: string };
}

export interface GatewayOrder {
  orderId: string;
  status: PaymentStatus;
  statusDetail: string | null;
  pix?: { qrCode: string; qrCodeBase64: string | null; ticketUrl: string | null };
  /** URL do desafio 3DS quando o cartão exige autenticação. */
  challengeUrl?: string | null;
}

export interface PaymentGateway {
  readonly name: string;
  readonly publicKey: string | null;
  createOrder(input: GatewayOrderInput): Promise<GatewayOrder>;
  getOrder(orderId: string): Promise<GatewayOrder | null>;
}

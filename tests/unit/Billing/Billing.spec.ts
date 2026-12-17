import { beforeEach, describe, expect, it } from 'bun:test';
import { createHmac } from 'node:crypto';
import { InMemoryAuditLog } from '../../../src/Audit/Infrastructure/InMemoryAuditLog';
import { BillingService } from '../../../src/Billing/Application/BillingService';
import { effectivePlan, Plan } from '../../../src/Billing/Domain/Plan';
import { verifyMercadoPagoSignature } from '../../../src/Billing/Infrastructure/MercadoPagoSignature';
import { FakePaymentGateway } from '../../../src/Billing/Infrastructure/FakePaymentGateway';
import { InMemoryBillingRepository } from '../../../src/Billing/Infrastructure/InMemoryBillingRepository';
import { UserService } from '../../../src/Identity/Application/UserService';
import { Role, type Actor } from '../../../src/Identity/Domain/Role';
import { InMemoryUserRepository } from '../../../src/Identity/Infrastructure/InMemoryUserRepository';
import { DomainError, ForbiddenError } from '../../../src/Shared/Domain/DomainError';

const root: Actor = { id: 'superadmin', name: 'root', role: Role.SuperAdmin, plan: Plan.Enterprise };
let now = new Date('2026-12-16T12:00:00Z');
let users: InMemoryUserRepository;
let userSvc: UserService;
let billing: BillingService;
let gateway: FakePaymentGateway;
let repo: InMemoryBillingRepository;
let audit: InMemoryAuditLog;
let acme: Actor;

beforeEach(async () => {
  now = new Date('2026-12-16T12:00:00Z');
  users = new InMemoryUserRepository();
  audit = new InMemoryAuditLog();
  repo = new InMemoryBillingRepository();
  gateway = new FakePaymentGateway();
  billing = new BillingService(repo, users, gateway, audit, () => now);
  userSvc = new UserService(users, audit, { trialPolicy: () => billing.signupTrial() });
  const u = await userSvc.create(root, { email: 'acme@example.test', name: 'Acme', password: 'senha-forte-123', role: Role.Admin });
  acme = { id: u.id, name: u.name, role: Role.Admin, plan: Plan.Free };
});

describe('Plano efetivo e trial', () => {
  it('trial vigente eleva o plano; vencido volta ao contratado', () => {
    const u = { plan: Plan.Free, trialPlan: Plan.Pro, trialEndsAt: new Date('2026-12-20T00:00:00Z') };
    expect(effectivePlan(u, now)).toBe(Plan.Pro);
    expect(effectivePlan(u, new Date('2026-12-21T00:00:00Z'))).toBe(Plan.Free);
    expect(effectivePlan({ ...u, plan: Plan.Enterprise }, now)).toBe(Plan.Enterprise);
  });

  it('trial automático em contas novas quando ligado no painel', async () => {
    await billing.updateSettings(root, { trial: { enabled: true, days: 14, plan: Plan.Pro } });
    const u = await userSvc.create(root, { email: 'beta@example.test', name: 'Beta', password: 'senha-forte-123', role: Role.Admin });
    expect(u.trialPlan).toBe(Plan.Pro);
    expect(u.trialEndsAt?.toISOString()).toBe('2026-12-30T12:00:00.000Z');
  });

  it('sem trial configurado, conta nova nasce Free sem trial', async () => {
    const u = await users.findById(acme.id);
    expect(u?.trialPlan).toBeNull();
  });

  it('superadmin concede trial manual; outros não', async () => {
    await expect(billing.grantTrial(acme, acme.id, Plan.Pro, 7)).rejects.toBeInstanceOf(ForbiddenError);
    await billing.grantTrial(root, acme.id, Plan.Enterprise, 7);
    const u = (await users.findById(acme.id))!;
    expect(effectivePlan(u, now)).toBe(Plan.Enterprise);
  });

  it('valida configurações', async () => {
    await expect(billing.updateSettings(root, { trial: { enabled: true, days: 0, plan: Plan.Pro } })).rejects.toBeInstanceOf(DomainError);
    await expect(billing.updateSettings(root, { trial: { enabled: true, days: 7, plan: Plan.Free as never } })).rejects.toBeInstanceOf(DomainError);
    await expect(billing.updateSettings(root, { prices: { PRO: 50, ENTERPRISE: 19990 } })).rejects.toBeInstanceOf(DomainError);
    await expect(billing.updateSettings(acme, { prices: { PRO: 4990, ENTERPRISE: 19990 } })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('Fluxo de caixa', () => {
  it('contabiliza pagamentos reais aprovados por data de aprovação e exclui o limite final', async () => {
    const createdAt = new Date('2026-11-20T12:00:00Z');
    const base = {
      accountId: acme.id, plan: Plan.Pro, method: 'pix', amountCents: 4990,
      status: 'approved', statusDetail: null, provider: 'mercadopago', createdAt, updatedAt: createdAt,
    } as const;
    for (const [id, approvedAt, provider] of [
      ['real', new Date('2026-12-01T09:00:00Z'), 'mercadopago'],
      ['fake', new Date('2026-12-01T09:00:00Z'), 'fake'],
      ['next', new Date('2027-01-01T00:00:00Z'), 'mercadopago'],
    ] as const) {
      await repo.savePayment({ ...base, id, providerOrderId: id, approvedAt, provider });
    }
    await repo.savePayment({ ...base, id: 'pending', providerOrderId: 'pending', approvedAt: null, status: 'pending' });

    expect(await billing.cashFlow(root, '2026-12')).toMatchObject({
      month: '2026-12', receivedCents: 4990, payments: 1,
      days: [{ day: '2026-12-01', receivedCents: 4990, payments: 1 }],
    });
    await expect(billing.cashFlow(acme, '2026-12')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(billing.cashFlow(root, '2026-13')).rejects.toBeInstanceOf(DomainError);
  });
});

describe('Checkout', () => {
  it('Pix: cria pedido com valor do servidor e só faz upgrade quando o webhook confirma', async () => {
    const r = await billing.checkout(acme, { plan: Plan.Pro, method: 'pix', payerEmail: 'fin@acme.com.br' });
    expect(r.status).toBe('pending');
    expect(r.pix?.qrCode).toBeTruthy();
    expect(gateway.lastOrder?.amountCents).toBe(4990);
    expect((await users.findById(acme.id))!.plan).toBe(Plan.Free);
    gateway.settle(r.providerOrderId, 'approved');
    await billing.handleNotification(r.providerOrderId);
    expect((await users.findById(acme.id))!.plan).toBe(Plan.Pro);
    // webhook repetido é idempotente
    await billing.handleNotification(r.providerOrderId);
    expect((await audit.list({ entityId: acme.id })).filter((e) => e.action === 'billing.upgraded')).toHaveLength(1);
  });

  it('cartão aprovado na hora faz upgrade e propaga para os usuários da conta', async () => {
    const mod = await userSvc.create(acme, { email: 'acme.mod@example.test', name: 'Mod', password: 'senha-forte-123', role: Role.Moderator });
    const r = await billing.checkout(acme, { plan: Plan.Enterprise, method: 'card', payerEmail: 'fin@acme.com.br', card: { token: 'tok_ok', paymentMethodId: 'visa', installments: 1 } });
    expect(r.status).toBe('approved');
    expect((await users.findById(acme.id))!.plan).toBe(Plan.Enterprise);
    expect((await users.findById(mod.id))!.plan).toBe(Plan.Enterprise);
  });

  it('cartão recusado não muda o plano', async () => {
    const r = await billing.checkout(acme, { plan: Plan.Pro, method: 'card', payerEmail: 'a@b.co', card: { token: 'tok_reject', paymentMethodId: 'visa', installments: 1 } });
    expect(r.status).toBe('rejected');
    expect((await users.findById(acme.id))!.plan).toBe(Plan.Free);
  });

  it('só a conta (admin) compra, só upgrade, e notificação de pedido desconhecido é ignorada', async () => {
    await expect(billing.checkout({ ...acme, role: Role.Moderator }, { plan: Plan.Pro, method: 'pix', payerEmail: 'a@b.co' })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(billing.checkout(acme, { plan: Plan.Free, method: 'pix', payerEmail: 'a@b.co' })).rejects.toBeInstanceOf(DomainError);
    await expect(billing.handleNotification('desconhecido')).resolves.toBeUndefined();
  });

  it('upgrade não rebaixa quem já subiu por outro caminho', async () => {
    const pix = await billing.checkout(acme, { plan: Plan.Pro, method: 'pix', payerEmail: 'a@b.co' });
    await billing.checkout(acme, { plan: Plan.Enterprise, method: 'card', payerEmail: 'a@b.co', card: { token: 'tok_ok', paymentMethodId: 'visa', installments: 1 } });
    gateway.settle(pix.providerOrderId, 'approved');
    await billing.handleNotification(pix.providerOrderId);
    expect((await users.findById(acme.id))!.plan).toBe(Plan.Enterprise);
  });
});

describe('Assinatura do webhook do Mercado Pago', () => {
  const secret = 'segredo-do-webhook';
  const sign = (id: string, rid: string, ts: string) => createHmac('sha256', secret).update(`id:${id};request-id:${rid};ts:${ts};`).digest('hex');
  const ts = String(Date.parse('2026-12-16T12:00:00Z'));
  const nowMs = Date.parse('2026-12-16T12:01:00Z');

  it('aceita assinatura válida (id em minúsculas no manifest)', () => {
    const v1 = sign('ord01abc', 'req-1', ts);
    expect(verifyMercadoPagoSignature({ xSignature: `ts=${ts},v1=${v1}`, xRequestId: 'req-1', dataId: 'ORD01ABC', secret, nowMs })).toBe(true);
  });

  it('recusa assinatura adulterada, ausente ou antiga demais', () => {
    const v1 = sign('ord01abc', 'req-1', ts);
    expect(verifyMercadoPagoSignature({ xSignature: `ts=${ts},v1=${v1}`, xRequestId: 'req-2', dataId: 'ORD01ABC', secret, nowMs })).toBe(false);
    expect(verifyMercadoPagoSignature({ xSignature: null, xRequestId: 'req-1', dataId: 'ORD01ABC', secret, nowMs })).toBe(false);
    expect(verifyMercadoPagoSignature({ xSignature: `ts=${ts},v1=${v1}`, xRequestId: 'req-1', dataId: 'ORD01ABC', secret, nowMs: nowMs + 60 * 60_000 })).toBe(false);
  });
});

import { Elysia, t } from 'elysia';
import type { Container } from '../../container';
import { authPlugin } from '../../Identity/Interfaces/AuthPlugin';
import { NotFoundError } from '../../Shared/Domain/DomainError';
import { FakePaymentGateway } from '../Infrastructure/FakePaymentGateway';
import { verifyMercadoPagoSignature } from '../Infrastructure/MercadoPagoSignature';

const PaidPlan = t.Union([t.Literal('PRO'), t.Literal('ENTERPRISE')]);
const ser = <T extends { createdAt: Date; updatedAt: Date; approvedAt: Date | null }>(p: T) => ({
  ...p, createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(), approvedAt: p.approvedAt?.toISOString() ?? null,
});

const requireActor = ({ actor, set }: { actor: unknown; set: { status?: number | string } }) => {
  if (!actor) {
    set.status = 401;
    return { error: 'Não autenticado' };
  }
};

/** Conta (admin): planos, checkout transparente e acompanhamento do pagamento. */
export const billingRoutes = (c: Container) =>
  new Elysia({ prefix: '/api/billing' })
    .use(authPlugin(c))
    .onBeforeHandle(requireActor)
    .get('/', ({ actor }) => c.billing.overview(actor!), { detail: { tags: ['Cobrança'], summary: 'Plano atual, trial, preços e chave pública do gateway' } })
    .post('/checkout', ({ actor, body }) => c.billing.checkout(actor!, body), {
      body: t.Object({
        plan: PaidPlan,
        method: t.Union([t.Literal('pix'), t.Literal('card')]),
        payerEmail: t.String({ maxLength: 120 }),
        card: t.Optional(t.Object({
          token: t.String({ maxLength: 128 }),
          paymentMethodId: t.String({ maxLength: 32 }),
          installments: t.Integer({ minimum: 1, maximum: 12 }),
          paymentTypeId: t.Optional(t.Union([t.Literal('credit_card'), t.Literal('debit_card')])),
        })),
      }),
      detail: { tags: ['Cobrança'], summary: 'Cria o pedido no gateway (o valor vem do servidor)' },
    })
    .get('/payments/:id', ({ actor, params }) => c.billing.paymentStatus(actor!, params.id), { detail: { tags: ['Cobrança'] } })
    // Só existe com o gateway fake (dev/demo): simula o Pix sendo pago.
    .post('/payments/:id/simulate', async ({ actor, params }) => {
      if (!(c.gateway instanceof FakePaymentGateway)) throw new NotFoundError('Não encontrado');
      const p = await c.billing.findOwnPayment(actor!, params.id);
      c.gateway.settle(p.providerOrderId, 'approved');
      return c.billing.paymentStatus(actor!, params.id);
    }, { detail: { tags: ['Cobrança'], summary: 'Somente modo de teste' } });

/** Painel do superadmin: trial, preços, pagamentos. */
export const billingAdminRoutes = (c: Container) =>
  new Elysia({ prefix: '/api/admin/billing' })
    .use(authPlugin(c))
    .onBeforeHandle(requireActor)
    .get('/settings', async ({ actor }) => ({ settings: await c.billing.settings(actor!), provider: c.gateway.name }), { detail: { tags: ['Console'] } })
    .put('/settings', ({ actor, body }) => c.billing.updateSettings(actor!, body), {
      body: t.Object({
        trial: t.Optional(t.Object({ enabled: t.Boolean(), days: t.Integer(), plan: PaidPlan })),
        prices: t.Optional(t.Object({ PRO: t.Integer(), ENTERPRISE: t.Integer() })),
      }),
      detail: { tags: ['Console'], summary: 'Free trial e preços (centavos)' },
    })
    .get('/payments', async ({ actor }) => (await c.billing.payments(actor!)).map(ser), { detail: { tags: ['Console'] } })
    .get('/cash-flow', ({ actor, query }) => c.billing.cashFlow(actor!, query.month), {
      query: t.Object({ month: t.String({ maxLength: 7 }) }), detail: { tags: ['Console'], summary: 'Entradas aprovadas por dia (UTC)' },
    })
    .post('/trials', async ({ actor, body }) => {
      await c.billing.grantTrial(actor!, body.userId, body.plan, body.days);
      return { ok: true };
    }, {
      body: t.Object({ userId: t.String({ maxLength: 64 }), plan: PaidPlan, days: t.Integer() }),
      detail: { tags: ['Console'], summary: 'Concede trial a uma conta' },
    });

/**
 * Webhook do Mercado Pago. Autenticado pela assinatura HMAC (x-signature);
 * o corpo só indica o pedido, o estado real é reconsultado na API.
 */
export const mercadoPagoWebhook = (c: Container) =>
  new Elysia().post('/api/webhooks/mercadopago', async ({ request, query, body, set }) => {
    const b = (body ?? {}) as { type?: string; data?: { id?: string } };
    const dataId = (query as Record<string, string | undefined>)['data.id'] ?? b.data?.id ?? null;
    const ok = verifyMercadoPagoSignature({
      xSignature: request.headers.get('x-signature'),
      xRequestId: request.headers.get('x-request-id'),
      dataId,
      secret: c.config.payments.webhookSecret,
    });
    if (!ok) {
      set.status = 401;
      return { error: 'Assinatura inválida' };
    }
    if (dataId && (b.type ?? (query as Record<string, string>).type ?? 'order') === 'order') await c.billing.handleNotification(dataId);
    return { ok: true };
  }, { detail: { tags: ['Cobrança'], summary: 'Notificações de pedidos (Orders API)' } });

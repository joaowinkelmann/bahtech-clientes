import { Elysia, t } from 'elysia';
import { operation } from '../../Shared/Interfaces/OpenApi';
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
    .get('/', ({ actor }) => c.billing.overview(actor!), { detail: operation("Cobrança", "Consultar opções de plano",
        "Retorna plano contratado e efetivo, avaliação, preços e configuração pública do gateway.", "session",
        { 200: "Resumo da cobrança." }) })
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
      detail: operation("Cobrança", "Criar checkout",
        "Um Admin pode contratar plano superior com Pix ou cartão. O valor vem do servidor. Cartão exige token do gateway e parcelas.", "session",
        { 200: "Pedido e instruções de pagamento.", 403: "Exige Admin da conta.", 404: "Conta não encontrada.", 422: "Plano, pagamento ou configuração inválida." }),
    })
    .get('/payments/:id', ({ actor, params }) => c.billing.paymentStatus(actor!, params.id), { detail: operation("Cobrança", "Consultar pagamento",
        "Consulta o pedido pelo ID e sincroniza o estado com o gateway. A conta vê os próprios pedidos.", "session",
        { 200: "Estado do pagamento.", 404: "Pagamento ausente ou fora da conta." }) })
    // Só existe com o gateway fake (dev/demo): simula o Pix sendo pago.
    .post('/payments/:id/simulate', async ({ actor, params }) => {
      if (!(c.gateway instanceof FakePaymentGateway)) throw new NotFoundError('Não encontrado');
      const p = await c.billing.findOwnPayment(actor!, params.id);
      c.gateway.settle(p.providerOrderId, 'approved');
      return c.billing.paymentStatus(actor!, params.id);
    }, { detail: operation("Cobrança", "Simular aprovação",
        "Aprova um pedido de teste no gateway fake e consulta o estado resultante.", "session",
        { 200: "Pagamento de teste atualizado.", 404: "Gateway fake desativado ou pedido indisponível." }) });

/** Painel do superadmin: trial, preços, pagamentos. */
export const billingAdminRoutes = (c: Container) =>
  new Elysia({ prefix: '/api/admin/billing' })
    .use(authPlugin(c))
    .onBeforeHandle(requireActor)
    .get('/settings', async ({ actor }) => ({ settings: await c.billing.settings(actor!), provider: c.gateway.name }), { detail: operation("Console", "Consultar configuração de cobrança",
        "Lista regras para avaliação, preços dos planos e gateway. Exclusivo do superadmin.", "session",
        { 200: "Configuração da plataforma.", 403: "Exige superadmin." }) })
    .put('/settings', ({ actor, body }) => c.billing.updateSettings(actor!, body), {
      body: t.Object({
        trial: t.Optional(t.Object({ enabled: t.Boolean(), days: t.Integer(), plan: PaidPlan })),
        prices: t.Optional(t.Object({ PRO: t.Integer(), ENTERPRISE: t.Integer() })),
      }),
      detail: operation("Console", "Atualizar configuração de cobrança",
        "Altera avaliação automática e preços em centavos. Envie apenas os grupos a alterar. Exclusivo do superadmin.", "session",
        { 200: "Configuração atualizada.", 403: "Exige superadmin.", 422: "Configuração inválida." }),
    })
    .get('/payments', async ({ actor }) => (await c.billing.payments(actor!)).map(ser), { detail: operation("Console", "Listar pagamentos da plataforma",
        "Lista os pedidos de planos para conferência pelo superadmin.", "session",
        { 200: "Lista de pagamentos.", 403: "Exige superadmin." }) })
    .get('/cash-flow', ({ actor, query }) => c.billing.cashFlow(actor!, query.month), {
      query: t.Object({ month: t.String({ maxLength: 7 }) }), detail: operation("Console", "Consultar fluxo de caixa",
        "Use month no formato AAAA-MM. Agrega recebimentos aprovados por dia em UTC e exclui simulações.", "session",
        { 200: "Totais do mês e por dia.", 403: "Exige superadmin.", 422: "Mês inválido." }),
    })
    .post('/trials', async ({ actor, body }) => {
      await c.billing.grantTrial(actor!, body.userId, body.plan, body.days);
      return { ok: true };
    }, {
      body: t.Object({ userId: t.String({ maxLength: 64 }), plan: PaidPlan, days: t.Integer() }),
      detail: operation("Console", "Conceder avaliação a uma conta",
        "Aplica um plano de teste por um número de dias. Exclusivo do superadmin.", "session",
        { 200: "Avaliação concedida.", 403: "Exige superadmin.", 404: "Conta não encontrada.", 422: "Dados inválidos." }),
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
  }, { detail: {
    ...operation('Cobrança', 'Receber notificação do Mercado Pago',
      'Valida a assinatura HMAC. O ID do pedido vem da query ou do corpo, e o status é consultado na Orders API.', 'webhook',
      { 200: 'Notificação recebida.', 401: 'Assinatura inválida.' }),
    parameters: [
      { name: 'x-request-id', in: 'header', required: true, schema: { type: 'string' } },
      { name: 'data.id', in: 'query', description: 'ID do pedido quando não enviado no corpo.', schema: { type: 'string' } },
      { name: 'type', in: 'query', schema: { type: 'string' } },
    ],
    requestBody: { content: { 'application/json': { schema: { type: 'object', properties: {
      type: { type: 'string', example: 'order' },
      data: { type: 'object', properties: { id: { type: 'string' } } },
    } } } } },
  } });

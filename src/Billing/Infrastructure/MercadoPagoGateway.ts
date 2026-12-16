import type { GatewayOrder, GatewayOrderInput, PaymentGateway, PaymentStatus } from '../Domain/Billing';

const API = 'https://api.mercadopago.com';
const brl = (cents: number) => (cents / 100).toFixed(2);

/** Status da Orders API -> status do nosso domínio. */
export function mapOrderStatus(status: string, detail: string | null): PaymentStatus {
  if (status === 'processed' && (detail === 'accredited' || detail === null)) return 'approved';
  if (status === 'failed' || status === 'canceled' || status === 'refunded') return detail === 'expired' ? 'expired' : 'rejected';
  if (detail === 'expired') return 'expired';
  return 'pending'; // created, processing, action_required (waiting_transfer, pending_challenge…)
}

/** Checkout Transparente via Orders API (recomendada pelo Mercado Pago para integrações novas). */
export class MercadoPagoGateway implements PaymentGateway {
  readonly name = 'mercadopago';
  constructor(
    private readonly accessToken: string,
    readonly publicKey: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async createOrder(i: GatewayOrderInput): Promise<GatewayOrder> {
    const payment =
      i.method === 'pix'
        ? { amount: brl(i.amountCents), payment_method: { id: 'pix', type: 'bank_transfer' }, expiration_time: 'PT30M' }
        : {
            amount: brl(i.amountCents),
            payment_method: {
              id: i.card!.paymentMethodId,
              type: i.card!.paymentTypeId ?? 'credit_card',
              token: i.card!.token,
              installments: i.card!.installments,
            },
          };
    const res = await this.fetcher(`${API}/v1/orders`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.accessToken}`,
        'content-type': 'application/json',
        'X-Idempotency-Key': i.idempotencyKey,
      },
      body: JSON.stringify({
        type: 'online',
        processing_mode: 'automatic',
        total_amount: brl(i.amountCents),
        external_reference: i.externalReference,
        description: i.description,
        payer: { email: i.payerEmail },
        transactions: { payments: [payment] },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok) throw new Error(`Mercado Pago recusou o pedido (${res.status}): ${body?.errors?.[0]?.code ?? body?.message ?? 'erro'}`);
    return this.toOrder(body);
  }

  async getOrder(orderId: string): Promise<GatewayOrder | null> {
    const res = await this.fetcher(`${API}/v1/orders/${encodeURIComponent(orderId)}`, {
      headers: { authorization: `Bearer ${this.accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Mercado Pago: falha ao consultar pedido (${res.status})`);
    return this.toOrder((await res.json()) as Record<string, any>);
  }

  private toOrder(o: Record<string, any>): GatewayOrder {
    const pay = o.transactions?.payments?.[0];
    const pm = pay?.payment_method ?? {};
    return {
      orderId: String(o.id),
      status: mapOrderStatus(String(o.status), o.status_detail ?? null),
      statusDetail: o.status_detail ?? null,
      pix: pm.qr_code ? { qrCode: pm.qr_code, qrCodeBase64: pm.qr_code_base64 ?? null, ticketUrl: pm.ticket_url ?? null } : undefined,
      challengeUrl: o.status_detail === 'pending_challenge' ? (pay?.url ?? o.url ?? null) : null,
    };
  }
}

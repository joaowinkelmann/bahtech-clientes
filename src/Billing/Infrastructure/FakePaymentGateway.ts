import type { GatewayOrder, GatewayOrderInput, PaymentGateway, PaymentStatus } from '../Domain/Billing';

/**
 * Gateway de desenvolvimento/testes: sem rede, sem credenciais.
 * Cartão com token "tok_reject" é recusado; qualquer outro é aprovado. Pix fica pendente até `settle`.
 */
export class FakePaymentGateway implements PaymentGateway {
  readonly name = 'fake';
  readonly publicKey = null;
  lastOrder: GatewayOrderInput | null = null;
  private orders = new Map<string, GatewayOrder>();

  async createOrder(input: GatewayOrderInput): Promise<GatewayOrder> {
    this.lastOrder = input;
    const orderId = `FAKE${crypto.randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`;
    const order: GatewayOrder =
      input.method === 'pix'
        ? {
            orderId,
            status: 'pending',
            statusDetail: 'waiting_transfer',
            pix: { qrCode: `00020126580014br.gov.bcb.pix-FAKE-${orderId}`, qrCodeBase64: null, ticketUrl: null },
          }
        : input.card?.token === 'tok_reject'
          ? { orderId, status: 'rejected', statusDetail: 'rejected_by_issuer' }
          : { orderId, status: 'approved', statusDetail: 'accredited' };
    this.orders.set(orderId, order);
    return order;
  }

  async getOrder(orderId: string) {
    return this.orders.get(orderId) ?? null;
  }

  /** Simula a confirmação do Pix (no Mercado Pago real, isso chega via webhook). */
  settle(orderId: string, status: PaymentStatus) {
    const o = this.orders.get(orderId);
    if (o) this.orders.set(orderId, { ...o, status, statusDetail: status === 'approved' ? 'accredited' : status });
  }
}

import { describe, expect, it } from 'bun:test';
import { mapOrderStatus, MercadoPagoGateway } from '../../../src/Billing/Infrastructure/MercadoPagoGateway';

function fakeFetch(reply: { status: number; body: unknown }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('Gateway Mercado Pago (Orders API)', () => {
  it('Pix: monta o pedido com idempotência e devolve QR', async () => {
    const { f, calls } = fakeFetch({
      status: 201,
      body: { id: 'ORD01', status: 'action_required', status_detail: 'waiting_transfer',
        transactions: { payments: [{ payment_method: { id: 'pix', qr_code: '000201…', qr_code_base64: 'iVBOR', ticket_url: 'https://mp/t' } }] } },
    });
    const gw = new MercadoPagoGateway('TEST-token', 'TEST-pk', f);
    const o = await gw.createOrder({ idempotencyKey: 'k1', externalReference: 'p1', amountCents: 4990, description: 'Plano PRO', payerEmail: 'a@b.co', method: 'pix' });
    expect(calls[0]!.url).toBe('https://api.mercadopago.com/v1/orders');
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(h['X-Idempotency-Key']).toBe('k1');
    expect(h.authorization).toBe('Bearer TEST-token');
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({ type: 'online', processing_mode: 'automatic', total_amount: '49.90', external_reference: 'p1' });
    expect(body.transactions.payments[0].payment_method).toEqual({ id: 'pix', type: 'bank_transfer' });
    expect(o).toMatchObject({ orderId: 'ORD01', status: 'pending', pix: { qrCode: '000201…', qrCodeBase64: 'iVBOR' } });
  });

  it('cartão: envia token do Brick; erro da API vira exceção sem vazar o token', async () => {
    const { f, calls } = fakeFetch({ status: 400, body: { errors: [{ code: 'invalid_card_token' }] } });
    const gw = new MercadoPagoGateway('TEST-token', 'TEST-pk', f);
    const err = await gw.createOrder({ idempotencyKey: 'k2', externalReference: 'p2', amountCents: 19990, description: 'x', payerEmail: 'a@b.co', method: 'card',
      card: { token: 'card-tok', paymentMethodId: 'master', installments: 1 } }).catch((e: Error) => e);
    expect(String(err)).toContain('invalid_card_token');
    expect(String(err)).not.toContain('card-tok');
    expect(JSON.parse(String(calls[0]!.init.body)).transactions.payments[0].payment_method).toEqual({ id: 'master', type: 'credit_card', token: 'card-tok', installments: 1 });
  });

  it('mapeia status', () => {
    expect(mapOrderStatus('processed', 'accredited')).toBe('approved');
    expect(mapOrderStatus('action_required', 'waiting_transfer')).toBe('pending');
    expect(mapOrderStatus('action_required', 'pending_challenge')).toBe('pending');
    expect(mapOrderStatus('failed', 'rejected_by_issuer')).toBe('rejected');
    expect(mapOrderStatus('expired', 'expired')).toBe('expired');
  });

  it('pedido inexistente → null', async () => {
    const { f } = fakeFetch({ status: 404, body: {} });
    expect(await new MercadoPagoGateway('t', 'pk', f).getOrder('nope')).toBeNull();
  });
});

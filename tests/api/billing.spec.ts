import { createHmac } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'bun:test';
import { SUPER, setup } from './helpers';

process.env.MP_WEBHOOK_SECRET = 'whsec-de-teste';
let api: Awaited<ReturnType<typeof setup>>;
let root: string, admin: string, mod: string;

beforeAll(async () => {
  api = await setup();
  root = await api.login(SUPER.email, SUPER.password);
  await api.call('PUT', '/api/admin/billing/settings', { token: root, body: { trial: { enabled: true, days: 7, plan: 'PRO' } } });
  await api.call('POST', '/api/users', { token: root, body: { email: 'conta.acme@example.test', name: 'Acme', password: 'senha-forte-123', role: 'ADMIN' } });
  admin = await api.login('conta.acme@example.test', 'senha-forte-123');
  await api.call('POST', '/api/users', { token: admin, body: { email: 'mod.acme@example.test', name: 'Mod', password: 'senha-forte-123', role: 'MODERATOR' } });
  mod = await api.login('mod.acme@example.test', 'senha-forte-123');
});

const sign = (dataId: string, requestId: string, ts = Math.floor(Date.now() / 1000)) =>
  `ts=${ts},v1=${createHmac('sha256', 'whsec-de-teste').update(`id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`).digest('hex')}`;

describe('Cobrança (API)', () => {
  it('conta nova ganha o trial configurado pelo superadmin', async () => {
    const r = await api.call('GET', '/api/billing', { token: admin });
    expect(r.json).toMatchObject({ plan: 'FREE', effectivePlan: 'PRO', trial: { plan: 'PRO' }, provider: 'fake', canPurchase: true });
    const me = await api.call('GET', '/api/auth/me', { token: admin });
    expect(me.json.plan).toBe('PRO');
  });

  it('só o superadmin mexe nas configurações', async () => {
    expect((await api.call('PUT', '/api/admin/billing/settings', { token: admin, body: { prices: { PRO: 100, ENTERPRISE: 200 } } })).status).toBe(403);
    expect((await api.call('GET', '/api/admin/billing/payments', { token: admin })).status).toBe(403);
  });

  it('moderador não compra', async () => {
    const r = await api.call('POST', '/api/billing/checkout', { token: mod, body: { plan: 'PRO', method: 'pix', payerEmail: 'a@acme.com' } });
    expect(r.status).toBe(403);
  });

  it('Pix: webhook sem assinatura é recusado; com assinatura válida faz o upgrade', async () => {
    const r = await api.call('POST', '/api/billing/checkout', { token: admin, body: { plan: 'ENTERPRISE', method: 'pix', payerEmail: 'fin@acme.com' } });
    expect(r.status).toBe(200);
    expect(r.json.status).toBe('pending');
    const order = r.json.providerOrderId as string;
    expect((await api.call('POST', `/api/webhooks/mercadopago?data.id=${order}&type=order`, { body: { type: 'order', data: { id: order } } })).status).toBe(401);
    expect((await api.call('POST', `/api/webhooks/mercadopago?data.id=${order}`, { body: { data: { id: order } }, headers: { 'x-signature': sign(order, 'r1', 1_600_000_000), 'x-request-id': 'r1' } })).status).toBe(401);

    (api.c.gateway as unknown as { settle(id: string, s: string): void }).settle(order, 'approved');
    const ok = await api.call('POST', `/api/webhooks/mercadopago?data.id=${order}&type=order`, {
      body: { type: 'order', action: 'order.processed', data: { id: order } },
      headers: { 'x-signature': sign(order, 'r2'), 'x-request-id': 'r2' },
    });
    expect(ok.status).toBe(200);
    expect((await api.call('GET', `/api/billing/payments/${r.json.paymentId}`, { token: admin })).json.status).toBe('approved');
    expect((await api.call('GET', '/api/auth/me', { token: mod })).json.plan).toBe('ENTERPRISE');
    const pays = await api.call('GET', '/api/admin/billing/payments', { token: root });
    expect(pays.json[0]).toMatchObject({ plan: 'ENTERPRISE', status: 'approved', amountCents: 19990 });
  });

  it('modo de teste: simular pagamento só no pagamento da própria conta', async () => {
    const other = await api.call('POST', '/api/users', { token: root, body: { email: 'conta.beta@example.test', name: 'Beta', password: 'senha-forte-123', role: 'ADMIN' } });
    const beta = await api.login('conta.beta@example.test', 'senha-forte-123');
    const r = await api.call('POST', '/api/billing/checkout', { token: beta, body: { plan: 'PRO', method: 'pix', payerEmail: 'b@beta.com' } });
    expect((await api.call('POST', `/api/billing/payments/${r.json.paymentId}/simulate`, { token: admin })).status).toBe(404);
    const s = await api.call('POST', `/api/billing/payments/${r.json.paymentId}/simulate`, { token: beta });
    expect(s.json.status).toBe('approved');
    expect(other.json.id).toBeTruthy();
  });

  it('CSP libera o SDK do Mercado Pago', async () => {
    const { createApp } = await import('../../src/app');
    const app = createApp(api.c, { webDist: 'web/dist' });
    const res = await app.handle(new Request('http://localhost/'));
    const csp = res.headers.get('content-security-policy') ?? '';
    if (csp) expect(csp).toContain('https://sdk.mercadopago.com');
  });
});

import { expect, it } from 'bun:test';
import { setup, SUPER } from './helpers';

it('expõe o fluxo de caixa mensal apenas ao superadmin', async () => {
  const { call, login } = await setup();
  const path = '/api/admin/billing/cash-flow?month=2026-12';
  expect((await call('GET', path)).status).toBe(401);
  const token = await login(SUPER.email, SUPER.password);
  await call('POST', '/api/users', { token, body: { email: 'admin-caixa@example.test', name: 'Admin', password: 'senha-forte-123', role: 'ADMIN' } });
  const admin = await login('admin-caixa@example.test', 'senha-forte-123');
  expect((await call('GET', path, { token: admin })).status).toBe(403);
  expect((await call('GET', path, { token })).json).toEqual({ month: '2026-12', days: [], payments: 0, receivedCents: 0 });
});

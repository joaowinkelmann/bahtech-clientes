import { expect, it } from 'bun:test';
import { setup, SUPER } from './helpers';

it('separa os portais e mantém o limite por IP compartilhado', async () => {
  const { c, call, login } = await setup();
  try {
    const root = await login(SUPER.email, SUPER.password);
    const operator = { email: 'conta.teste@example.test', password: 'senha-forte-123' };
    const created = await call('POST', '/api/users', { token: root, body: { ...operator, name: 'Conta teste', role: 'ADMIN' } });
    expect(created.status).toBe(201);

    const passwordLogin = (body: unknown) => call('POST', '/api/auth/login', { body });
    expect((await passwordLogin(SUPER)).status).toBe(401);
    expect((await passwordLogin({ ...operator, portal: 'platform' })).status).toBe(401);
    expect((await passwordLogin(operator)).status).toBe(200);

    const limit = Number(process.env.LOGIN_RATE_LIMIT ?? 10);
    for (let index = 4; index < limit; index++) {
      expect((await passwordLogin(index % 2 ? operator : { ...SUPER, portal: 'platform' })).status).toBe(200);
    }
    const limited = await passwordLogin({ ...SUPER, portal: 'platform' });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('set-cookie')).toBeNull();
  } finally {
    await c.close();
  }
});

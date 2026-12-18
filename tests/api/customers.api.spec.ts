import { beforeAll, describe, expect, it } from 'bun:test';
import { customerBody, setup, SUPER } from './helpers';

let ctx: Awaited<ReturnType<typeof setup>>;
let root: string, admin: string, mod: string, viewer: string;

beforeAll(async () => {
  ctx = await setup();
  root = await ctx.login(SUPER.email, SUPER.password);
  for (const [u, role] of [['ana', 'ADMIN'], ['moe', 'MODERATOR'], ['vic', 'VIEWER']] as const) {
    const r = await ctx.call('POST', '/api/users', { token: root, body: { email: u + "@example.test", name: u.toUpperCase(), password: 'senha-forte-123', role } });
    expect(r.status).toBe(201);
  }
  admin = await ctx.login('ana@example.test', 'senha-forte-123');
  mod = await ctx.login('moe@example.test', 'senha-forte-123');
  viewer = await ctx.login('vic@example.test', 'senha-forte-123');
});

describe('API pública', () => {
  it('versão e health sem login', async () => {
    expect((await ctx.call('GET', '/api/version')).json.version).toBe('1.2.3-test');
    expect((await ctx.call('GET', '/api/health')).json.status).toBe('ok');
  });

  it('headers de segurança', async () => {
    const r = await ctx.call('GET', '/api/version');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('x-frame-options')).toBe('DENY');
  });

  it('clientes exigem login', async () => {
    expect((await ctx.call('GET', '/api/customers')).status).toBe(401);
  });
});

describe('Login', () => {
  it('seta cookie httpOnly e SameSite=Strict', async () => {
    const r = await ctx.call('POST', '/api/auth/login', { body: { ...SUPER, portal: 'platform' } });
    const cookie = r.headers.get('set-cookie')!;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(r.json.token).toBeUndefined();
  });

  it('erro genérico para senha errada', async () => {
    const r = await ctx.call('POST', '/api/auth/login', { body: { email: 'ana@example.test', password: 'x' } });
    expect(r.status).toBe(401);
    expect(r.json.error).toBe('E-mail ou senha inválidos');
  });

  it('token adulterado é ignorado', async () => {
    expect((await ctx.call('GET', '/api/auth/me', { token: admin.slice(0, -2) + 'xx' })).status).toBe(401);
  });

  it('bloqueia mutação com cookie vinda de outra origem (CSRF)', async () => {
    const r = await ctx.call('POST', '/api/customers', { body: customerBody, headers: { origin: 'https://evil.example', host: 'localhost' } });
    expect(r.status).toBe(403);
  });
});

describe('Fluxo de clientes', () => {
  let id: string;

  it('moderador cadastra; leitor não', async () => {
    expect((await ctx.call('POST', '/api/customers', { token: viewer, body: customerBody })).status).toBe(403);
    const r = await ctx.call('POST', '/api/customers', { token: mod, body: customerBody });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ status: 'PENDING', cpf: '529.982.247-25', phone: '(51) 92004-4576' });
    id = r.json.id;
  });

  it('valida campos e devolve detalhes por campo', async () => {
    const r = await ctx.call('POST', '/api/customers', {
      token: mod,
      body: { ...customerBody, cpf: '111.111.111-11', address: { ...customerBody.address, city: '' } },
    });
    expect(r.status).toBe(422);
    expect(r.json.details.map((d: any) => d.field).sort()).toEqual(['address.city', 'cpf']);
  });

  it('rejeita cadastro com dígito verificador incorreto', async () => {
    const r = await ctx.call('POST', '/api/customers', {
      token: mod,
      body: { ...customerBody, cpf: '529.982.247-24' },
    });
    expect(r.status).toBe(422);
    expect(r.json.details).toEqual([{ field: 'cpf', message: 'CPF inválido' }]);
  });

  it('CPF duplicado = 409', async () => {
    expect((await ctx.call('POST', '/api/customers', { token: mod, body: customerBody })).status).toBe(409);
  });

  it('filtra por nome e CPF', async () => {
    expect((await ctx.call('GET', '/api/customers?name=MARIA', { token: viewer })).json.total).toBe(1);
    expect((await ctx.call('GET', '/api/customers?cpf=52998', { token: mod })).json.total).toBe(1);
    expect((await ctx.call('GET', '/api/customers?cpf=52998', { token: viewer })).status).toBe(403);
  });

  it('leitor recebe CPF mascarado', async () => {
    expect((await ctx.call('GET', `/api/customers/${id}`, { token: viewer })).json.cpf).toBe('***.982.247-**');
  });

  it('edita', async () => {
    const r = await ctx.call('PUT', `/api/customers/${id}`, { token: mod, body: { ...customerBody, name: 'Maria Souza' } });
    expect(r.json.name).toBe('Maria Souza');
  });

  it('ciclo de status com permissões', async () => {
    expect((await ctx.call('POST', `/api/customers/${id}/status`, { token: mod, body: { action: 'activate' } })).json.status).toBe('ACTIVE');
    expect((await ctx.call('POST', `/api/customers/${id}/status`, { token: mod, body: { action: 'suspend' } })).status).toBe(422);
    expect((await ctx.call('POST', `/api/customers/${id}/status`, { token: mod, body: { action: 'inactivate', reason: 'Duplicado' } })).status).toBe(403);
    const r = await ctx.call('POST', `/api/customers/${id}/status`, { token: admin, body: { action: 'inactivate', reason: 'Duplicado' } });
    expect(r.json.status).toBe('INACTIVE');
    expect((await ctx.call('POST', `/api/customers/${id}/status`, { token: admin, body: { action: 'reactivate' } })).status).toBe(422);
    expect((await ctx.call('GET', '/api/customers', { token: admin })).json.total).toBe(0);
    expect((await ctx.call('GET', '/api/customers?includeInactive=true', { token: admin })).json.total).toBe(1);
  });

  it('histórico só para admin+', async () => {
    expect((await ctx.call('GET', `/api/customers/${id}/history`, { token: mod })).status).toBe(403);
    const h = await ctx.call('GET', `/api/customers/${id}/history`, { token: admin });
    expect(h.json.map((e: any) => e.action)).toEqual(['customer.created', 'customer.updated', 'customer.activated', 'customer.inactivated']);
    expect(h.json[1].changes).toEqual(['name']);
    expect(h.json[0].via).toBe('api');
  });

  it('anonimização só para superadmin', async () => {
    expect((await ctx.call('DELETE', `/api/customers/${id}`, { token: admin })).status).toBe(403);
    expect((await ctx.call('DELETE', `/api/customers/${id}`, { token: root })).status).toBe(204);
    expect((await ctx.call('GET', `/api/customers/${id}`, { token: root })).status).toBe(404);
  });

  it('CEP', async () => {
    expect((await ctx.call('GET', '/api/cep/90010-150', { token: viewer })).json.city).toBe('Porto Alegre');
    expect((await ctx.call('GET', '/api/cep/99999999', { token: viewer })).status).toBe(404);
    expect((await ctx.call('GET', '/api/cep/123', { token: viewer })).status).toBe(422);
  });
});

describe('Usuários', () => {
  it('admin não cria admin; usuário desativado perde acesso na hora', async () => {
    expect((await ctx.call('POST', '/api/users', { token: admin, body: { email: 'adm2@example.test', name: 'X', password: 'senha-forte-123', role: 'ADMIN' } })).status).toBe(403);
    const r = await ctx.call('POST', '/api/users', { token: admin, body: { email: 'tmp@example.test', name: 'Tmp', password: 'senha-forte-123', role: 'VIEWER' } });
    const t = await ctx.login('tmp@example.test', 'senha-forte-123');
    expect((await ctx.call('GET', '/api/customers', { token: t })).status).toBe(200);
    await ctx.call('PATCH', `/api/users/${r.json.id}`, { token: admin, body: { active: false } });
    expect((await ctx.call('GET', '/api/customers', { token: t })).status).toBe(401);
  });

  it('lista usuários sem hash de senha', async () => {
    const r = await ctx.call('GET', '/api/users', { token: admin });
    expect(JSON.stringify(r.json)).not.toContain('argon2');
  });
});

import { beforeAll, describe, expect, it } from 'bun:test';
import { buildCsp } from '../../src/app';
import { SUPER, setup } from './helpers';

let api: Awaited<ReturnType<typeof setup>>;

beforeAll(async () => {
  api = await setup();
});

describe('Cabeçalhos de segurança', () => {
  it('isola a janela e os recursos da origem', async () => {
    const r = await api.call('GET', '/api/health');
    expect(r.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(r.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(r.headers.get('origin-agent-cluster')).toBe('?1');
  });

  it('respostas da API não ficam em cache', async () => {
    const token = await api.login(SUPER.username, SUPER.password);
    const r = await api.call('GET', '/api/auth/me', { token });
    expect(r.headers.get('cache-control')).toBe('no-store');
  });

  it('metadados públicos do OAuth continuam legíveis por outras origens', async () => {
    const r = await api.call('GET', '/.well-known/oauth-authorization-server');
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
    expect(r.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
  });

  it('logout limpa o cache do navegador', async () => {
    const r = await api.call('POST', '/api/auth/logout');
    expect(r.headers.get('clear-site-data')).toBe('"cache"');
  });

  it('recebe relatórios de violação de CSP sem quebrar', async () => {
    const r = await api.call('POST', '/api/csp-report', {
      body: { 'csp-report': { 'violated-directive': 'require-trusted-types-for', 'blocked-uri': 'trusted-types-sink' } },
    });
    expect(r.status).toBe(204);
  });
});

describe('CSP do app web', () => {
  it('produção: bloqueia plugins, força https e exige Trusted Types', () => {
    const { enforce, reportOnly } = buildCsp({ isProd: true, basePath: '/bahtech', payments: { provider: 'fake' } });
    expect(enforce).toContain("object-src 'none'");
    expect(enforce).toContain('upgrade-insecure-requests');
    expect(enforce).toContain("frame-ancestors 'none'");
    expect(enforce).toContain("require-trusted-types-for 'script'");
    expect(enforce).toContain('report-uri /bahtech/api/csp-report');
    expect(reportOnly).toBeUndefined();
  });

  it('com Mercado Pago real, Trusted Types fica em observação (o SDK injeta HTML)', () => {
    const { enforce, reportOnly } = buildCsp({ isProd: true, basePath: '', payments: { provider: 'mercadopago' } });
    expect(enforce).not.toContain('require-trusted-types-for');
    expect(reportOnly).toContain("require-trusted-types-for 'script'");
  });

  it('desenvolvimento não força https (localhost em http)', () => {
    expect(buildCsp({ isProd: false, basePath: '' }).enforce).not.toContain('upgrade-insecure-requests');
  });
});

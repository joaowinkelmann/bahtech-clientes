import { accessRoutes, oauthRoutes } from './Access/Interfaces/AccessRoutes';
import { eventRoutes } from './Flags/Interfaces/EventRoutes';
import { billingAdminRoutes, billingRoutes, mercadoPagoWebhook } from './Billing/Interfaces/BillingRoutes';
import { cors } from '@elysia/cors';
import { openapi } from '@elysia/openapi';
import { Elysia } from 'elysia';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Container } from './container';
import { customerRoutes } from './Customers/Interfaces/CustomerRoutes';
import { authRoutes } from './Identity/Interfaces/AuthRoutes';
import { userRoutes } from './Identity/Interfaces/UserRoutes';
import { profileRoutes } from './Identity/Interfaces/ProfileRoutes';
import { mcpOpenApi, mcpRoutes } from './Mcp/Interfaces/McpRoutes';
import { toHttpError } from './Shared/Interfaces/Http';
import { operation } from './Shared/Interfaces/OpenApi';
import { adminRoutes, metricsRoute } from './System/Interfaces/AdminRoutes';
import { systemRoutes } from './System/Interfaces/SystemRoutes';

/**
 * CSP do app web. O React não usa sinks de HTML, então Trusted Types é regra
 * (`trusted-types 'none'`: nenhum innerHTML/eval de string). Com o Mercado Pago real,
 * o SDK do Brick injeta HTML, e aí Trusted Types fica só em observação (Report-Only).
 */
export function buildCsp(cfg: { isProd: boolean; basePath: string; payments?: { provider: string } }) {
  const report = `${cfg.basePath}/api/csp-report`;
  const enforce = [
    "default-src 'self'",
    // Mercado Pago: SDK do Card Payment Brick e iframes seguros dos campos do cartão (PCI).
    "script-src 'self' https://sdk.mercadopago.com https://http2.mlstatic.com",
    // 'unsafe-inline' só em estilo: o Brick do Mercado Pago injeta <style>. Scripts inline seguem bloqueados.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://*.mlstatic.com https://*.mercadopago.com",
    "font-src 'self'",
    "connect-src 'self' https://api.mercadopago.com https://*.mercadopago.com https://*.mercadolibre.com https://*.mlstatic.com",
    "frame-src https://*.mercadopago.com https://*.mercadolibre.com https://*.mlstatic.com",
    "object-src 'none'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(cfg.isProd ? ['upgrade-insecure-requests'] : []),
    `report-uri ${report}`,
  ].join('; ');
  const trustedTypes = ["require-trusted-types-for 'script'", "trusted-types 'none'"];
  if (cfg.payments?.provider === 'mercadopago') {
    return { enforce, reportOnly: [...trustedTypes, `report-uri ${report}`].join('; ') };
  }
  return { enforce: [enforce, ...trustedTypes].join('; '), reportOnly: undefined };
}

/** Rotas usadas por clientes de fora do navegador do app (CLIs, IDEs, claude.ai): CORS aberto, sem cookie. */
const PUBLIC_API = /^\/(mcp|oauth\/(token|register)|\.well-known\/|api\/webhooks\/)/;

export function createApp(c: Container, opts: { webDist?: string } = {}) {
  const webDist = opts.webDist ?? join(process.cwd(), 'web/dist');
  const csp = buildCsp(c.config);
  const app = new Elysia()
    .onError(({ error, code, set }) => {
      const mapped = toHttpError(error);
      if (mapped) {
        set.status = mapped.status;
        return mapped.body;
      }
      if (code === 'VALIDATION') {
        set.status = 422;
        return { error: 'Requisição inválida', details: [] };
      }
      if (code === 'NOT_FOUND') {
        set.status = 404;
        return { error: 'Não encontrado' };
      }
      console.error(error);
      set.status = 500;
      return { error: 'Erro interno' };
    })
    .onRequest(({ store }) => {
      (store as Record<string, number>).t0 = performance.now();
    })
    .onAfterResponse({ as: 'global' }, ({ request, route, set, store }) => {
      const t0 = (store as Record<string, number>).t0;
      if (!route?.startsWith('/api') && route !== '/mcp') return;
      c.metrics.record(`${request.method} ${route}`, Number(set.status ?? 200), t0 ? performance.now() - t0 : 0);
    })
    .onRequest(({ request, set }) => {
      const path = new URL(request.url).pathname;
      if (!PUBLIC_API.test(path)) return;
      const h = set.headers as Record<string, string>;
      h['Access-Control-Allow-Origin'] = '*';
      h['Cross-Origin-Resource-Policy'] = 'cross-origin';
      h['Access-Control-Expose-Headers'] = 'WWW-Authenticate, Mcp-Session-Id';
      if (request.method === 'OPTIONS') {
        h['Access-Control-Allow-Methods'] = 'GET, POST, DELETE, OPTIONS';
        h['Access-Control-Allow-Headers'] = 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id';
        h['Access-Control-Max-Age'] = '600';
        return new Response(null, { status: 204, headers: h });
      }
    })
    .onAfterHandle({ as: 'global' }, ({ set, path }) => {
      const h = set.headers as Record<string, string>;
      // Dados de cliente (PII) não devem ficar no cache do navegador nem de proxies.
      if (path.startsWith('/api/')) h['Cache-Control'] ??= 'no-store';
      h['X-Content-Type-Options'] = 'nosniff';
      h['X-Frame-Options'] = 'DENY';
      h['Referrer-Policy'] = 'strict-origin-when-cross-origin';
      h['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=(), usb=()';
      // Isola a janela (sem window.opener entre origens) e o processo da origem.
      h['Cross-Origin-Opener-Policy'] = 'same-origin';
      h['Origin-Agent-Cluster'] = '?1';
      // Metadados OAuth/MCP são lidos por clientes de outras origens; o resto fica restrito à própria origem.
      h['Cross-Origin-Resource-Policy'] ??= 'same-origin';
      h['X-App-Version'] = c.config.version.version;
      if (c.config.isProd) h['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains';
    })
    // CSRF: mutações autenticadas por cookie precisam vir da mesma origem.
    .onBeforeHandle({ as: 'global' }, ({ request, set, path }) => {
      if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
      // Endpoints sem cookie (OAuth, MCP por Bearer, webhooks): CSRF não se aplica.
      if (PUBLIC_API.test(path)) return;
      if (request.headers.get('authorization')) return;
      const origin = request.headers.get('origin');
      if (!origin) return;
      const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
      if (new URL(origin).host !== host && !c.config.corsOrigins.includes(origin)) {
        set.status = 403;
        return { error: 'Origem não permitida' };
      }
    })
    .use(c.config.corsOrigins.length ? cors({ origin: c.config.corsOrigins, credentials: true }) : new Elysia())
    .use(
      openapi({
        path: '/api/docs',
        // /customers/export.csv é uma rota da API, apesar da extensão.
        exclude: { staticFile: false },
        scalar: { url: `${c.config.basePath}/api/docs/json` },
        documentation: {
          info: {
            title: 'Bahtech Clientes API',
            description: 'Referência da API HTTP do Bahtech.',
            version: c.config.version.version,
          },
          servers: [{ url: c.config.basePath || '/' }],
          paths: { '/mcp': mcpOpenApi },
          components: { securitySchemes: {
            bearer: { type: 'http', scheme: 'bearer', description: 'JWT emitido pelo login. Tokens OAuth e API keys também são aceitos em /mcp.' },
            sessionCookie: { type: 'apiKey', in: 'cookie', name: 'bt_session', description: 'Cookie HttpOnly da sessão web.' },
            metricsToken: { type: 'http', scheme: 'bearer', description: 'Token configurado em METRICS_TOKEN.' },
            mercadoPagoSignature: { type: 'apiKey', in: 'header', name: 'x-signature', description: 'Assinatura HMAC da notificação do Mercado Pago.' },
          } },
        },
      }),
    )
    // Relatórios de violação de CSP (report-uri). Só registra um resumo; corpo limitado a 8 KiB.
    .post('/api/csp-report', async ({ request, set }) => {
      const raw = (await request.text()).slice(0, 8192);
      try {
        const r = JSON.parse(raw)?.['csp-report'] ?? {};
        console.warn(JSON.stringify({ msg: 'csp-violation', directive: r['violated-directive'] ?? r['effective-directive'], blocked: r['blocked-uri'], source: r['source-file'] }));
      } catch { /* relatório malformado: ignora */ }
      set.status = 204;
    }, { parse: 'none', detail: {
      ...operation('Sistema', 'Receber relatório de CSP',
        'Recebe relatórios de violação da política de conteúdo enviados pelo navegador. O registro guarda um resumo e limita o conteúdo lido para análise.', 'pub',
        { 204: 'Relatório recebido.' }),
      requestBody: { content: { 'application/csp-report': { schema: { type: 'object' } } } },
    } })
    .use(systemRoutes(c))
    .use(authRoutes(c))
    .use(customerRoutes(c))
    .use(userRoutes(c))
    .use(profileRoutes(c))
    .use(adminRoutes(c))
    .use(metricsRoute(c))
    .use(oauthRoutes(c))
    .use(accessRoutes(c))
    .use(eventRoutes(c))
    .use(billingRoutes(c))
    .use(billingAdminRoutes(c))
    .use(mercadoPagoWebhook(c))
    .use(mcpRoutes(c));

  if (existsSync(webDist)) {
    const index = Bun.file(join(webDist, 'index.html'));
    app.get('/*', async ({ path, set }) => {
      const rel = decodeURIComponent(path).replace(/^\/+/, '').replace(/\.\.+/g, '');
      if (rel === 'admin/') {
        set.status = 308;
        set.headers.Location = '../admin';
        return;
      }
      const file = Bun.file(join(webDist, rel));
      set.headers['Content-Security-Policy'] = csp.enforce;
      if (csp.reportOnly) set.headers['Content-Security-Policy-Report-Only'] = csp.reportOnly;
      if (rel && (await file.exists())) {
        if (rel.startsWith('assets/')) set.headers['Cache-Control'] = 'public, max-age=31536000, immutable';
        return file;
      }
      // no-transform: impede a Cloudflare de injetar scripts (beacon, detecção de bots) que a CSP bloquearia.
      set.headers['Cache-Control'] = 'no-cache, no-transform';
      return index;
    }, { detail: { hide: true } });
  }
  return app;
}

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
import { mcpRoutes } from './Mcp/Interfaces/McpRoutes';
import { toHttpError } from './Shared/Interfaces/Http';
import { adminRoutes, metricsRoute } from './System/Interfaces/AdminRoutes';
import { systemRoutes } from './System/Interfaces/SystemRoutes';

const CSP = [
  "default-src 'self'",
  // Mercado Pago: SDK do Card Payment Brick e iframes seguros dos campos do cartão (PCI).
  "script-src 'self' https://sdk.mercadopago.com https://http2.mlstatic.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://*.mlstatic.com https://*.mercadopago.com",
  "font-src 'self'",
  "connect-src 'self' https://api.mercadopago.com https://*.mercadopago.com https://*.mercadolibre.com https://*.mlstatic.com",
  "frame-src https://*.mercadopago.com https://*.mercadolibre.com https://*.mlstatic.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

/** Rotas usadas por clientes de fora do navegador do app (CLIs, IDEs, claude.ai): CORS aberto, sem cookie. */
const PUBLIC_API = /^\/(mcp|oauth\/(token|register)|\.well-known\/|api\/webhooks\/)/;

export function createApp(c: Container, opts: { webDist?: string } = {}) {
  const webDist = opts.webDist ?? join(process.cwd(), 'web/dist');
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
      h['Access-Control-Expose-Headers'] = 'WWW-Authenticate, Mcp-Session-Id';
      if (request.method === 'OPTIONS') {
        h['Access-Control-Allow-Methods'] = 'GET, POST, DELETE, OPTIONS';
        h['Access-Control-Allow-Headers'] = 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id';
        h['Access-Control-Max-Age'] = '600';
        return new Response(null, { status: 204, headers: h });
      }
    })
    .onAfterHandle({ as: 'global' }, ({ set }) => {
      const h = set.headers as Record<string, string>;
      h['X-Content-Type-Options'] = 'nosniff';
      h['X-Frame-Options'] = 'DENY';
      h['Referrer-Policy'] = 'strict-origin-when-cross-origin';
      h['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=()';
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
        documentation: {
          info: { title: 'Bahtech Clientes API', version: c.config.version.version },
          components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
        },
      }),
    )
    .use(systemRoutes(c))
    .use(authRoutes(c))
    .use(customerRoutes(c))
    .use(userRoutes(c))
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
      const file = Bun.file(join(webDist, rel));
      set.headers['Content-Security-Policy'] = CSP;
      if (rel && (await file.exists())) {
        if (rel.startsWith('assets/')) set.headers['Cache-Control'] = 'public, max-age=31536000, immutable';
        return file;
      }
      set.headers['Cache-Control'] = 'no-cache';
      return index;
    });
  }
  return app;
}

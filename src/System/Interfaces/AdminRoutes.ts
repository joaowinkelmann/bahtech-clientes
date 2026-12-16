import { Elysia, t } from 'elysia';
import type { Container } from '../../container';
import { isFlagKey } from '../../Flags/Domain/FeatureFlag';
import { authPlugin } from '../../Identity/Interfaces/AuthPlugin';
import { DomainError } from '../../Shared/Domain/DomainError';

/** Console do superadmin: saúde do sistema e feature flags. */
export const adminRoutes = (c: Container) =>
  new Elysia({ prefix: '/api/admin' })
    .use(authPlugin(c))
    .onBeforeHandle(({ actor, set }) => {
      if (!actor) {
        set.status = 401;
        return { error: 'Não autenticado' };
      }
    })
    .get('/system', ({ actor }) => c.system.overview(actor!), { detail: { tags: ['Console'], summary: 'Container, bancos/réplicas e métricas HTTP' } })
    .get('/flags', ({ actor }) => c.flags.list(actor!), { detail: { tags: ['Console'] } })
    .put(
      '/flags/:key',
      async ({ actor, params, body }) => {
        if (!isFlagKey(params.key)) throw new DomainError('Feature flag desconhecida', 'key');
        await c.flags.set(actor!, params.key, body.userId ?? null, body.enabled);
        return c.flags.list(actor!);
      },
      {
        body: t.Object({ userId: t.Optional(t.Nullable(t.String({ maxLength: 64 }))), enabled: t.Nullable(t.Boolean()) }),
        detail: { tags: ['Console'], summary: 'Liga/desliga para um usuário ou global (enabled=null remove o override)' },
      },
    );

/** /metrics no formato Prometheus, protegido por METRICS_TOKEN (scraper interno). */
export const metricsRoute = (c: Container) =>
  new Elysia().get('/metrics', async ({ headers, set }) => {
    const token = c.config.metricsToken;
    if (!token || headers.authorization !== `Bearer ${token}`) {
      set.status = 404;
      return 'Not Found';
    }
    set.headers['content-type'] = 'text/plain; version=0.0.4';
    return c.system.prometheus();
  });

import { Elysia, t } from 'elysia';
import { operation } from '../../Shared/Interfaces/OpenApi';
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
    .get('/system', ({ actor }) => c.system.overview(actor!), { detail: operation("Console", "Consultar saúde do sistema",
        "Mostra métricas do processo, container, bancos e requisições HTTP. Exclusivo do superadmin.", "session",
        { 200: "Métricas operacionais.", 403: "Exige superadmin." }) })
    .get('/flags', ({ actor }) => c.flags.list(actor!), { detail: operation("Console", "Listar feature flags",
        "Mostra catálogo, rollout e valores ajustados por usuário ou para todos. Exclusivo do superadmin.", "session",
        { 200: "Catálogo e estado das flags.", 403: "Exige superadmin." }) })
    .put(
      '/flags/:key',
      async ({ actor, params, body }) => {
        if (!isFlagKey(params.key)) throw new DomainError('Feature flag desconhecida', 'key');
        await c.flags.set(actor!, params.key, body.userId ?? null, body.enabled);
        return c.flags.list(actor!);
      },
      {
        body: t.Object({ userId: t.Optional(t.Nullable(t.String({ maxLength: 64 }))), enabled: t.Nullable(t.Boolean()) }),
        detail: operation("Console", "Alterar valor de feature flag",
        "Use userId para ajustar uma conta ou omita para todos. enabled=null remove o valor ajustado. Exclusivo do superadmin.", "session",
        { 200: "Catálogo atualizado.", 403: "Exige superadmin.", 422: "Flag inválida ou gerenciada por provedor externo." }),
      },
    )
    .put(
      '/flags/:key/rollout',
      async ({ actor, params, body }) => {
        if (!isFlagKey(params.key)) throw new DomainError('Feature flag desconhecida', 'key');
        await c.flags.setRollout(actor!, params.key, body);
        return c.flags.list(actor!);
      },
      {
        body: t.Object({ stage: t.Union([t.Literal('canary'), t.Literal('default'), t.Literal('stable')]), percent: t.Integer() }),
        detail: operation("Console", "Configurar rollout de feature flag",
        "Define o anel de release da flag e a porcentagem liberada para o próximo anel. Exclusivo do superadmin.", "session",
        { 200: "Catálogo atualizado.", 403: "Exige superadmin.", 422: "Configuração inválida." }),
      },
    )
    .put('/accounts/:id/channel', ({ actor, params, body }) => c.users.setChannel(actor!, params.id, body.channel), {
      body: t.Object({ channel: t.Union([t.Literal('stable'), t.Literal('default'), t.Literal('canary')]) }),
      detail: operation("Console", "Alterar canal de release",
        "Define o canal da conta e da equipe. Stable mantém a conta fora do Canary. Exclusivo do superadmin.", "session",
        { 200: "Conta atualizada.", 403: "Exige superadmin.", 404: "Conta não encontrada.", 422: "Canal inválido." }),
    });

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
  }, {
    detail: operation('Sistema', 'Coletar métricas Prometheus',
      'Exige o Bearer configurado em METRICS_TOKEN. Use esta rota no scraper de métricas.', 'metrics',
      { 200: 'Métricas em texto no formato Prometheus.', 404: 'Métricas desativadas ou token inválido.' }, ['text/plain']),
  });

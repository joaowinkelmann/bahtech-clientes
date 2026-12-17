import { Elysia, t } from 'elysia';
import { clientIp } from '../../Shared/Interfaces/Http';
import type { Container } from '../../container';
import { authPlugin } from '../../Identity/Interfaces/AuthPlugin';
import { ForbiddenError } from '../../Shared/Domain/DomainError';
import { CustomerBody } from '../../Shared/Interfaces/Http';
import { STATUS_LABEL } from '../Domain/CustomerStatus';

// Evita injeção de fórmula ao abrir no Excel/Sheets.
const csvCell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
import { CustomerStatus } from '../Domain/CustomerStatus';

const StatusQuery = t.Optional(t.Enum(CustomerStatus));

export const customerRoutes = (c: Container) =>
  new Elysia({ prefix: '/api' })
    .use(authPlugin(c))
    .onBeforeHandle(({ actor, set }) => {
      if (!actor) {
        set.status = 401;
        return { error: 'Não autenticado' };
      }
    })
    .resolve(({ actor, authVia, server, request }) => ({
      me: actor!,
      meta: { via: authVia, ip: clientIp(c, request, server) },
    }))
    .get(
      '/customers',
      ({ me, query }) =>
        c.customers.list(me, {
          name: query.name,
          cpf: query.cpf,
          status: query.status as CustomerStatus | undefined,
          includeInactive: query.includeInactive === 'true',
          page: query.page,
          pageSize: query.pageSize,
          sortBy: query.sortBy,
          sortDirection: query.sortDirection,
        }),
      {
        query: t.Object({
          name: t.Optional(t.String({ maxLength: 120 })),
          cpf: t.Optional(t.String({ maxLength: 14 })),
          status: StatusQuery,
          includeInactive: t.Optional(t.String()),
          page: t.Optional(t.Numeric({ minimum: 1 })),
          pageSize: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
          sortBy: t.Optional(t.Union([t.Literal('name'), t.Literal('cpf'), t.Literal('phone'), t.Literal('address')])),
          sortDirection: t.Optional(t.Union([t.Literal('asc'), t.Literal('desc')])),
        }),
        detail: { tags: ['Clientes'], summary: 'Lista com filtros por nome, CPF e status' },
      },
    )
    .get(
      '/customers/export.csv',
      async ({ me, meta, set, query }) => {
        if (!(await c.flags.isEnabled(me, 'customers.export_csv'))) throw new ForbiddenError('Exportação não habilitada para este usuário');
        const rows: string[] = ['Nome;CPF;Telefone;Endereço completo;Status'];
        for (let page = 1; ; page++) {
          const r = await c.customers.list(me, { includeInactive: query.includeInactive === 'true', page, pageSize: 100 });
          for (const x of r.items) rows.push([x.name, x.cpf, x.phone, x.fullAddress, STATUS_LABEL[x.status]].map(csvCell).join(';'));
          if (page * 100 >= r.total) break;
        }
        await c.audit.record({
          at: new Date(), actor: me, action: 'customer.exported', entityType: 'customer', entityId: '*',
          before: null, after: null, changes: [], reason: `${rows.length - 1} linhas`, via: meta.via, ip: meta.ip,
        });
        set.headers['content-type'] = 'text/csv; charset=utf-8';
        set.headers['content-disposition'] = `attachment; filename="clientes-${new Date().toISOString().slice(0, 10)}.csv"`;
        return '\uFEFF' + rows.join('\r\n');
      },
      { query: t.Object({ includeInactive: t.Optional(t.String()) }), detail: { tags: ['Clientes'], summary: 'Exporta CSV (feature flag customers.export_csv)' } },
    )
    .get('/customers/stats', ({ me }) => c.customers.stats(me), { detail: { tags: ['Clientes'] } })
    .get('/customers/:id', ({ me, params }) => c.customers.get(me, params.id), { detail: { tags: ['Clientes'] } })
    .post(
      '/customers',
      async ({ me, meta, body, set }) => {
        set.status = 201;
        return c.customers.register(me, body, meta);
      },
      { body: CustomerBody, detail: { tags: ['Clientes'], summary: 'Cadastra cliente (nasce Pendente)' } },
    )
    .put('/customers/:id', ({ me, meta, params, body }) => c.customers.update(me, params.id, body, meta), {
      body: CustomerBody,
      detail: { tags: ['Clientes'] },
    })
    .post(
      '/customers/:id/status',
      ({ me, meta, params, body }) => c.customers.changeStatus(me, params.id, body.action, body.reason ?? null, meta),
      {
        body: t.Object({
          action: t.Union([t.Literal('activate'), t.Literal('suspend'), t.Literal('inactivate')]),
          reason: t.Optional(t.Nullable(t.String({ maxLength: 280 }))),
        }),
        detail: { tags: ['Clientes'], summary: 'Ativar, suspender ou inativar' },
      },
    )
    .delete(
      '/customers/:id',
      async ({ me, meta, params, set }) => {
        await c.customers.anonymize(me, params.id, meta);
        set.status = 204;
      },
      { detail: { tags: ['Clientes'], summary: 'Anonimização LGPD (somente superadmin)' } },
    )
    .get('/customers/:id/history', async ({ me, params }) => {
      if (!(await c.flags.isEnabled(me, 'customers.history'))) throw new ForbiddenError('Histórico não habilitado para este usuário');
      return c.customers.history(me, params.id);
    }, { detail: { tags: ['Auditoria'] } })
    .get(
      '/cep/:cep',
      async ({ params, set }) => {
        const r = await c.cep.find(params.cep);
        if (!r) {
          set.status = 404;
          return { error: 'CEP não encontrado' };
        }
        return r;
      },
      { detail: { tags: ['Clientes'], summary: 'Consulta endereço por CEP (ViaCEP com cache)' } },
    );

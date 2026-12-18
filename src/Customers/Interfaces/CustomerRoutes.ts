import { Elysia, t } from 'elysia';
import { clientIp } from '../../Shared/Interfaces/Http';
import { operation } from '../../Shared/Interfaces/OpenApi';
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
          name: t.Optional(t.String({ maxLength: 120, description: 'Trecho do nome, sem distinguir caixa ou acentos.' })),
          cpf: t.Optional(t.String({ maxLength: 14, description: 'CPF completo ou parcial. Requer acesso ao CPF completo.' })),
          status: StatusQuery,
          includeInactive: t.Optional(t.String()),
          page: t.Optional(t.Numeric({ minimum: 1 })),
          pageSize: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
          sortBy: t.Optional(t.Union([t.Literal('name'), t.Literal('cpf'), t.Literal('phone'), t.Literal('address')])),
          sortDirection: t.Optional(t.Union([t.Literal('asc'), t.Literal('desc')])),
        }),
        detail: operation("Clientes", "Listar clientes",
        "Lista a carteira com filtros, paginação e ordenação. Use includeInactive=true para incluir inativos. Filtrar ou ordenar por CPF exige acesso ao CPF completo.", "session",
        { 200: "Página com itens e total.", 403: "Sem acesso ao filtro ou à ordenação por CPF.", 422: "Filtros inválidos." }),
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
      { query: t.Object({ includeInactive: t.Optional(t.String()) }), detail: operation("Clientes", "Exportar carteira em CSV",
        "Exporta os registros visíveis na carteira. A opção includeInactive=true inclui inativos. Requer a flag customers.export_csv.", "session",
        { 200: "Arquivo CSV.", 403: "Exportação indisponível." }, ['text/csv']) },
    )
    .get('/customers/stats', ({ me }) => c.customers.stats(me), { detail: operation("Clientes", "Contar clientes por status",
        "Conta os cadastros da carteira por status, incluindo os inativos.", "session",
        { 200: "Contagens por status." }) })
    .get('/customers/:id', ({ me, params }) => c.customers.get(me, params.id), { detail: operation("Clientes", "Consultar cliente",
        "Retorna o cadastro pelo ID dentro da carteira. O CPF é mascarado para o papel Leitor.", "session",
        { 200: "Cadastro do cliente.", 404: "Cliente ausente ou fora da carteira." }) })
    .post(
      '/customers',
      async ({ me, meta, body, set }) => {
        set.status = 201;
        return c.customers.register(me, body, meta);
      },
      { body: CustomerBody, detail: operation("Clientes", "Cadastrar cliente",
        "Cria um cadastro pendente. Moderador e Admin podem cadastrar. Os campos de contato e endereço são validados antes de salvar.", "session",
        { 201: "Cadastro criado.", 403: "Sem permissão de cadastro.", 409: "CPF já cadastrado na carteira.", 422: "Campos inválidos." }) },
    )
    .put('/customers/:id', ({ me, meta, params, body }) => c.customers.update(me, params.id, body, meta), {
      body: CustomerBody,
      detail: operation("Clientes", "Editar cliente",
        "Atualiza contato e endereço de um cadastro editável. A alteração de status usa uma operação própria.", "session",
        { 200: "Cadastro atualizado.", 403: "Sem permissão de edição.", 404: "Cliente ausente ou fora da carteira.", 409: "CPF já cadastrado na carteira.", 422: "Campos inválidos ou cliente inativo." }),
    })
    .post(
      '/customers/:id/status',
      ({ me, meta, params, body }) => c.customers.changeStatus(me, params.id, body.action, body.reason ?? null, meta),
      {
        body: t.Object({
          action: t.Union([t.Literal('activate'), t.Literal('suspend'), t.Literal('inactivate')]),
          reason: t.Optional(t.Nullable(t.String({ maxLength: 280 }))),
        }),
        detail: operation("Clientes", "Alterar status",
        "Ative um pendente, suspenda um ativo ou inative um pendente, ativo ou suspenso. Suspensão e inativação exigem motivo. Inativar exige permissão de Admin.", "session",
        { 200: "Cadastro com o novo status.", 403: "Sem permissão de alterar o status.", 404: "Cliente ausente ou fora da carteira.", 422: "Transição ou motivo inválido." }),
      },
    )
    .delete(
      '/customers/:id',
      async ({ me, meta, params, set }) => {
        await c.customers.anonymize(me, params.id, meta);
        set.status = 204;
      },
      { detail: operation("Clientes", "Anonimizar cliente",
        "Remove dados pessoais do cadastro e de sua trilha de auditoria. Exclusivo do superadmin.", "session",
        { 204: "Dados pessoais anonimizados.", 403: "Exige superadmin.", 404: "Cliente não encontrado." }) },
    )
    .get('/customers/:id/history', async ({ me, params }) => {
      if (!(await c.flags.isEnabled(me, 'customers.history'))) throw new ForbiddenError('Histórico não habilitado para este usuário');
      return c.customers.history(me, params.id);
    }, { detail: operation("Auditoria", "Consultar histórico do cliente",
        "Lista alterações do cliente, incluindo autor, data e diferenças. Requer permissão de auditoria e a flag customers.history.", "session",
        { 200: "Eventos de auditoria.", 403: "Histórico indisponível.", 404: "Cliente ausente ou fora da carteira." }) })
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
      { detail: operation("Clientes", "Consultar endereço por CEP",
        "Busca o CEP no ViaCEP, com cache. Use oito dígitos, com ou sem hífen.", "session",
        { 200: "Endereço localizado.", 404: "CEP não encontrado.", 422: "CEP inválido." }) },
    );

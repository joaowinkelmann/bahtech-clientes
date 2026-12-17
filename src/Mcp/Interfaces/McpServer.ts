import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Container } from '../../container';
import { actorCan, type Actor, type Permission } from '../../Identity/Domain/Role';
import { toHttpError } from '../../Shared/Interfaces/Http';

const address = z.object({
  cep: z.string().describe('CEP, com ou sem hífen'),
  city: z.string(),
  state: z.string().length(2).describe('UF, ex.: RS'),
  street: z.string().describe('Logradouro'),
  district: z.string().describe('Bairro'),
  number: z.string(),
  complement: z.string().nullish(),
});
const customer = { name: z.string(), cpf: z.string(), phone: z.string(), email: z.string().max(254).nullable().optional(), address };

const ok = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  structuredContent: (Array.isArray(data) ? { items: data } : data) as Record<string, unknown>,
});

async function run(fn: () => Promise<unknown>) {
  try {
    return ok(await fn());
  } catch (e) {
    const mapped = toHttpError(e);
    if (!mapped) throw e;
    return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(mapped.body) }] };
  }
}

/**
 * Servidor MCP do back-office. As ferramentas são registradas conforme o papel do ator:
 * um Leitor nem enxerga as ferramentas de escrita. Tudo passa pelos mesmos casos de uso
 * da API, então RBAC e auditoria (via = "mcp") são idênticos.
 */
const READ_PERMS: Permission[] = ['customers:read', 'customers:read_pii', 'audit:read', 'plans:manage'];

/** scopes = escopos do token (API key ou OAuth). Sem customers.write, só ferramentas de leitura. */
export function createMcpServer(c: Container, actor: Actor, scopes: readonly string[] = ['customers.read', 'customers.write']): McpServer {
  const server = new McpServer({ name: 'bahtech-clientes', version: c.config.version.version });
  const meta = { via: 'mcp' as const };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tool = (perm: Permission, name: string, def: any, cb: (args: any) => Promise<unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const scoped = READ_PERMS.includes(perm) ? scopes.includes('customers.read') : scopes.includes('customers.write');
    if (actorCan(actor, perm) && scoped) (server.registerTool as any)(name, def, (args: any) => run(() => cb(args)));
  };

  tool('customers:read', 'buscar_clientes', {
    title: 'Buscar clientes',
    description: 'Lista clientes filtrando por nome (sem acento), CPF parcial e status. Por padrão esconde inativos.',
    inputSchema: {
      nome: z.string().optional(),
      cpf: z.string().optional(),
      status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED', 'INACTIVE']).optional(),
      incluirInativos: z.boolean().optional(),
      pagina: z.number().int().min(1).optional(),
    },
    annotations: { readOnlyHint: true },
  }, (a) => c.customers.list(actor, { name: a.nome, cpf: a.cpf, status: a.status, includeInactive: a.incluirInativos, page: a.pagina }));

  tool('customers:read', 'obter_cliente', {
    title: 'Obter cliente',
    description: 'Retorna um cliente pelo id.',
    inputSchema: { id: z.string() },
    annotations: { readOnlyHint: true },
  }, (a) => c.customers.get(actor, a.id));

  tool('customers:read', 'resumo_clientes', {
    title: 'Resumo da carteira',
    description: 'Quantidade de clientes por status.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, () => c.customers.stats(actor));

  tool('customers:read', 'consultar_cep', {
    title: 'Consultar CEP',
    description: 'Endereço de um CEP brasileiro (ViaCEP).',
    inputSchema: { cep: z.string() },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async (a) => (await c.cep.find(a.cep)) ?? { error: 'CEP não encontrado' });

  tool('plans:manage', 'fluxo_caixa', {
    title: 'Fluxo de caixa da plataforma',
    inputSchema: { mes: z.string().regex(/^\d{4}-\d{2}$/) },
    annotations: { readOnlyHint: true },
  }, ({ mes }) => c.billing.cashFlow(actor, mes));

  tool('customers:create', 'cadastrar_cliente', {
    title: 'Cadastrar cliente',
    description: 'Cadastra um cliente (nasce Pendente). Valida CPF, telefone, CEP e UF.',
    inputSchema: customer,
  }, (a) => c.customers.register(actor, a, meta));

  tool('customers:update', 'atualizar_cliente', {
    title: 'Atualizar cliente',
    description: 'Substitui os dados cadastrais de um cliente não inativo.',
    inputSchema: { id: z.string(), ...customer },
    annotations: { idempotentHint: true },
  }, ({ id, ...input }) => c.customers.update(actor, id, input, meta));

  tool('customers:activate', 'alterar_status_cliente', {
    title: 'Alterar status do cliente',
    description:
      'Ações: activate (Pendente→Ativo), suspend (Ativo→Suspenso, exige motivo), inactivate (→Inativo, exige motivo, só admin).',
    inputSchema: {
      id: z.string(),
      acao: z.enum(['activate', 'suspend', 'inactivate']),
      motivo: z.string().optional(),
    },
    annotations: { destructiveHint: true },
  }, (a) => c.customers.changeStatus(actor, a.id, a.acao, a.motivo ?? null, meta));

  tool('audit:read', 'historico_cliente', {
    title: 'Histórico do cliente',
    description: 'Trilha de auditoria: quem alterou o quê, quando e por qual canal.',
    inputSchema: { id: z.string() },
    annotations: { readOnlyHint: true },
  }, (a) => c.customers.history(actor, a.id));

  return server;
}

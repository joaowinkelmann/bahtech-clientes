import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { Elysia } from 'elysia';
import { operation } from '../../Shared/Interfaces/OpenApi';
import type { Container } from '../../container';
import { authPlugin } from '../../Identity/Interfaces/AuthPlugin';
import { createMcpServer } from './McpServer';

const protocolVersion = { name: 'MCP-Protocol-Version', in: 'header' as const, schema: { type: 'string' as const }, description: 'Versão negociada na inicialização.' };
const mcpErrors = { 401: 'Bearer ausente ou inválido.', 403: 'MCP indisponível para a conta.', 400: 'Mensagem ou versão do protocolo inválida.' };

export const mcpOpenApi = {
  post: {
    ...operation('MCP', 'Enviar mensagem MCP', 'Processa mensagens JSON-RPC via Streamable HTTP. Use JWT da API, chave MCP ou token OAuth com o escopo da ferramenta.', 'bearer', {
      ...mcpErrors, 200: 'Resposta JSON-RPC.', 202: 'Notificação aceita.', 406: 'Envie Accept com application/json e text/event-stream.', 415: 'Envie Content-Type application/json.',
    }),
    operationId: 'postMcpMessage',
    parameters: [protocolVersion],
    requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' as const }, example: { jsonrpc: '2.0', id: 1, method: 'tools/list' } } } },
  },
  get: {
    ...operation('MCP', 'Abrir fluxo MCP', 'Abre um fluxo SSE com Accept text/event-stream. O transporte é stateless e não emite ID de sessão.', 'bearer', {
      ...mcpErrors, 200: 'Fluxo SSE.', 406: 'Envie Accept: text/event-stream.',
    }, ['text/event-stream']),
    operationId: 'getMcpStream',
    parameters: [protocolVersion],
  },
  delete: {
    ...operation('MCP', 'Encerrar transporte MCP', 'Aceita o encerramento pelo cliente. Esta instância não mantém uma sessão MCP persistente.', 'bearer', {
      ...mcpErrors, 200: 'Transporte encerrado.',
    }),
    operationId: 'deleteMcpTransport',
    parameters: [protocolVersion],
  },
};

/** MCP via Streamable HTTP, sem estado: cada request monta um servidor com as ferramentas do papel do ator. */
export const mcpRoutes = (c: Container) =>
  new Elysia()
    .use(authPlugin(c))
    .all('/mcp', async ({ actor, authVia, scopes, request, set }) => {
      if (!actor || authVia !== 'api') {
        set.status = 401;
        // RFC 9728: aponta o cliente MCP para a descoberta do OAuth.
        set.headers['WWW-Authenticate'] = `Bearer resource_metadata="${c.config.publicUrl}/.well-known/oauth-protected-resource"`;
        return { error: 'MCP exige Authorization: Bearer <token>' };
      }
      if (!(await c.flags.isEnabled(actor, 'mcp.access'))) {
        set.status = 403;
        return { error: 'MCP não habilitado para este usuário' };
      }
      const server = createMcpServer(c, actor, scopes);
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      await server.connect(transport);
      const res = await transport.handleRequest(request);
      void server.close();
      return res;
    }, { parse: 'none', detail: { hide: true } });

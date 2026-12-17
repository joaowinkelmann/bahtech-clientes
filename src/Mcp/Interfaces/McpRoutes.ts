import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { Elysia } from 'elysia';
import type { Container } from '../../container';
import { authPlugin } from '../../Identity/Interfaces/AuthPlugin';
import { createMcpServer } from './McpServer';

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
    }, { parse: 'none', detail: { tags: ['MCP'], summary: 'Endpoint MCP (Streamable HTTP)' } });

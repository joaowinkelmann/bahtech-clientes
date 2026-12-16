import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { buildContainer } from '../../container';
import { loadConfig } from '../../Shared/Infrastructure/Config';
import { createMcpServer } from './McpServer';

// Uso local (Claude Desktop/Code): MCP_USERNAME e MCP_PASSWORD de um usuário do sistema.
const config = loadConfig();
const c = await buildContainer(config);
const actor = await c.auth.login(process.env.MCP_USERNAME ?? '', process.env.MCP_PASSWORD ?? '');
await createMcpServer(c, actor).connect(new StdioServerTransport());

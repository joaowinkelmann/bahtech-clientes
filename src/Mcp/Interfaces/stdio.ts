import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { buildContainer } from '../../container';
import { loadConfig } from '../../Shared/Infrastructure/Config';
import { createMcpServer } from './McpServer';

// Uso local (Claude Desktop/Code): MCP_EMAIL e MCP_PASSWORD de um usuário do sistema.
const config = loadConfig();
const c = await buildContainer(config);
const actor = await c.auth.login(process.env.MCP_EMAIL ?? '', process.env.MCP_PASSWORD ?? '');
await createMcpServer(c, actor).connect(new StdioServerTransport());

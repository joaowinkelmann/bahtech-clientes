/** Como conectar cada cliente de IA ao servidor MCP. Comandos são código: não passam pelo i18n. */
export type ClientId = 'claude-code' | 'claude-desktop' | 'gemini' | 'codex' | 'cursor' | 'vscode';
export type Mode = 'oauth' | 'key';

export const CLIENTS: { id: ClientId; name: string }[] = [
  { id: 'claude-code', name: 'Claude Code' },
  { id: 'claude-desktop', name: 'Claude Desktop' },
  { id: 'gemini', name: 'Gemini CLI' },
  { id: 'codex', name: 'Codex CLI' },
  { id: 'cursor', name: 'Cursor' },
  { id: 'vscode', name: 'VS Code' },
];

export const KEY_PLACEHOLDER = '<SUA_API_KEY>';

/** where = onde colar: terminal ou arquivo de configuração (chave i18n connect.where.*). */
export function snippet(client: ClientId, mode: Mode, url: string, name: string, key: string): { where: 'terminal' | 'file' | 'url'; file?: string; code: string } {
  const json = (o: unknown) => JSON.stringify(o, null, 2);
  if (mode === 'oauth') {
    switch (client) {
      case 'claude-code': return { where: 'terminal', code: `claude mcp add --transport http ${name} ${url}` };
      case 'claude-desktop': return { where: 'url', code: url };
      case 'gemini': return { where: 'terminal', code: `gemini mcp add --transport http ${name} ${url}` };
      case 'codex': return { where: 'terminal', code: `codex mcp add ${name} --url ${url}\ncodex mcp login ${name}` };
      case 'cursor': return { where: 'file', file: '~/.cursor/mcp.json', code: json({ mcpServers: { [name]: { url } } }) };
      case 'vscode': return { where: 'terminal', code: `code --add-mcp '${JSON.stringify({ name, type: 'http', url })}'` };
    }
  }
  const bearer = `Bearer ${key}`;
  switch (client) {
    case 'claude-code': return { where: 'terminal', code: `claude mcp add --transport http ${name} ${url} \\\n  --header "Authorization: ${bearer}"` };
    case 'claude-desktop':
      return {
        where: 'file', file: 'claude_desktop_config.json',
        code: json({ mcpServers: { [name]: { command: 'npx', args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${BAHTECH_AUTH}'], env: { BAHTECH_AUTH: bearer } } } }),
      };
    case 'gemini': return { where: 'terminal', code: `gemini mcp add --transport http ${name} ${url} \\\n  --header "Authorization: ${bearer}"` };
    case 'codex': return { where: 'terminal', code: `export BAHTECH_TOKEN="${key}"\ncodex mcp add ${name} --url ${url} --bearer-token-env-var BAHTECH_TOKEN` };
    case 'cursor': return { where: 'file', file: '~/.cursor/mcp.json', code: json({ mcpServers: { [name]: { url, headers: { Authorization: bearer } } } }) };
    case 'vscode':
      // O VS Code pede a chave na primeira vez e guarda no cofre dele: nada em texto puro no arquivo.
      return {
        where: 'file', file: '.vscode/mcp.json',
        code: json({ inputs: [{ type: 'promptString', id: 'bahtech-key', description: 'Bahtech API key', password: true }], servers: { [name]: { type: 'http', url, headers: { Authorization: 'Bearer ${input:bahtech-key}' } } } }),
      };
  }
}

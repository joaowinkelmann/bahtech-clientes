/** Acesso de ferramentas de IA (MCP): API keys pessoais e autorizações OAuth 2.1. */
export const SCOPES = ['customers.read', 'customers.write'] as const;
export type Scope = (typeof SCOPES)[number];
export const isScope = (s: string): s is Scope => (SCOPES as readonly string[]).includes(s);

export interface AccessKey {
  id: string;
  userId: string;
  kind: 'pat' | 'oauth';
  name: string;
  clientId: string | null;
  clientName: string | null;
  scopes: Scope[];
  /** SHA-256 do token de acesso atual (o token em si nunca é guardado). */
  accessHash: string;
  refreshHash: string | null;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  refreshExpiresAt: Date | null;
  revokedAt: Date | null;
}

export interface OAuthClient {
  clientId: string;
  name: string;
  redirectUris: string[];
  createdAt: Date;
}

export interface PendingAuthorization {
  id: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: Scope[];
  state: string | null;
  resource: string | null;
  expiresAt: Date;
}

export interface AuthorizationCode {
  hash: string;
  clientId: string;
  userId: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: Scope[];
  expiresAt: Date;
}

export interface AccessStore {
  saveClient(c: OAuthClient): Promise<void>;
  getClient(id: string): Promise<OAuthClient | null>;
  savePending(p: PendingAuthorization): Promise<void>;
  getPending(id: string): Promise<PendingAuthorization | null>;
  deletePending(id: string): Promise<void>;
  saveCode(c: AuthorizationCode): Promise<void>;
  /** Busca e apaga numa operação só: o código vale uma vez. */
  takeCode(hash: string): Promise<AuthorizationCode | null>;
  saveKey(k: AccessKey): Promise<void>;
  getKey(id: string): Promise<AccessKey | null>;
  findByAccessHash(hash: string): Promise<AccessKey | null>;
  findByRefreshHash(hash: string): Promise<AccessKey | null>;
  listByUser(userId: string): Promise<AccessKey[]>;
}

/**
 * redirect_uri aceitos no registro dinâmico (RFC 7591 + RFC 8252):
 * https, loopback http (porta livre) e esquemas privados de app (cursor://, vscode://).
 */
export function validRedirectUri(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.hash) return false;
  if (u.protocol === 'https:') return true;
  if (u.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  return /^[a-z][a-z0-9+.-]*\.?[a-z0-9+.-]*:$/.test(u.protocol) && !['javascript:', 'data:', 'file:', 'vbscript:', 'blob:'].includes(u.protocol);
}

/** Compara redirect_uri; para loopback a porta pode mudar a cada execução (RFC 8252 §7.3). */
export function redirectMatches(registered: string, requested: string): boolean {
  if (registered === requested) return true;
  try {
    const a = new URL(registered), b = new URL(requested);
    const loop = (h: string) => ['localhost', '127.0.0.1', '[::1]'].includes(h);
    return a.protocol === 'http:' && b.protocol === 'http:' && loop(a.hostname) && a.hostname === b.hostname && a.pathname === b.pathname;
  } catch {
    return false;
  }
}

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AuditLog } from '../../Audit/Domain/AuditEntry';
import { Role, type Actor } from '../../Identity/Domain/Role';
import { DomainError, ForbiddenError, NotFoundError } from '../../Shared/Domain/DomainError';
import { isScope, redirectMatches, SCOPES, validRedirectUri, type AccessKey, type AccessStore, type Scope } from '../Domain/Access';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const rand = (n = 32) => randomBytes(n).toString('base64url');
const ACCESS_TTL_S = 3600;
const REFRESH_TTL_MS = 30 * 86_400_000;
const CODE_TTL_MS = 2 * 60_000;
const PENDING_TTL_MS = 10 * 60_000;

/** Erro no formato do OAuth (RFC 6749 §5.2): vira { error, error_description } na rota. */
export class OAuthError extends DomainError {
  constructor(readonly code: string, description: string) {
    super(description, code);
  }
}

export interface KeyView {
  id: string;
  kind: 'pat' | 'oauth';
  name: string;
  clientName: string | null;
  scopes: Scope[];
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

const view = (k: AccessKey): KeyView => ({
  id: k.id, kind: k.kind, name: k.name, clientName: k.clientName, scopes: k.scopes, prefix: k.prefix,
  createdAt: k.createdAt.toISOString(), lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
  expiresAt: (k.kind === 'oauth' ? k.refreshExpiresAt : k.expiresAt)?.toISOString() ?? null,
});

function parseScopes(raw: string | undefined | null): Scope[] {
  const list = (raw ?? '').split(/\s+/).filter(Boolean);
  if (list.length === 0) return [...SCOPES];
  if (!list.every(isScope)) throw new OAuthError('invalid_scope', `Escopos válidos: ${SCOPES.join(', ')}`);
  return [...new Set(list)] as Scope[];
}

/**
 * Servidor de autorização OAuth 2.1 mínimo para clientes MCP (Claude, Cursor, VS Code, Gemini, Codex):
 * registro dinâmico (RFC 7591), authorization code + PKCE S256 obrigatório, refresh com rotação e
 * detecção de reuso. Tokens são opacos e guardados só como hash; tudo revogável pelo usuário.
 */
export class AccessService {
  constructor(
    private readonly store: AccessStore,
    private readonly audit: AuditLog,
    private readonly opts: { resolveActor: (userId: string) => Promise<Actor | null>; now?: () => number },
  ) {}

  private now() {
    return this.opts.now?.() ?? Date.now();
  }

  private guardUser(actor: Actor) {
    // O superadmin vive só no .env: não ganha credencial de longa duração.
    if (actor.role === Role.SuperAdmin) throw new ForbiddenError('O superadmin não usa API keys; entre com uma conta de usuário');
  }

  // ---------- API keys ----------

  async createKey(actor: Actor, input: { name: string; scopes: string[]; expiresInDays: number | null }) {
    this.guardUser(actor);
    const name = (input.name ?? '').trim();
    if (name.length < 1 || name.length > 60) throw new DomainError('Dê um nome de 1 a 60 caracteres', 'name');
    if (!input.scopes.length || !input.scopes.every(isScope)) throw new DomainError('Escopo inválido', 'scopes');
    if (input.expiresInDays !== null && (!Number.isInteger(input.expiresInDays) || input.expiresInDays < 1 || input.expiresInDays > 365)) {
      throw new DomainError('Validade de 1 a 365 dias', 'expiresInDays');
    }
    const token = `bt_pat_${rand()}`;
    const now = this.now();
    const key: AccessKey = {
      id: crypto.randomUUID(), userId: actor.id, kind: 'pat', name, clientId: null, clientName: null,
      scopes: [...new Set(input.scopes)] as Scope[], accessHash: sha(token), refreshHash: null, prefix: token.slice(0, 14),
      createdAt: new Date(now), lastUsedAt: null, expiresAt: input.expiresInDays ? new Date(now + input.expiresInDays * 86_400_000) : null,
      refreshExpiresAt: null, revokedAt: null,
    };
    await this.store.saveKey(key);
    await this.log(actor, 'access.key_created', key.id, { name, scopes: key.scopes });
    return { token, key: view(key) };
  }

  async list(actor: Actor): Promise<KeyView[]> {
    const now = this.now();
    return (await this.store.listByUser(actor.id))
      .filter((k) => !k.revokedAt && !((k.kind === 'oauth' ? k.refreshExpiresAt : k.expiresAt) && +(k.kind === 'oauth' ? k.refreshExpiresAt! : k.expiresAt!) < now))
      .map(view);
  }

  async revoke(actor: Actor, id: string) {
    const k = await this.store.getKey(id);
    if (!k) throw new NotFoundError('Chave não encontrada');
    if (k.userId !== actor.id) throw new ForbiddenError('A chave é de outro usuário');
    await this.store.saveKey({ ...k, revokedAt: new Date(this.now()) });
    await this.log(actor, k.kind === 'oauth' ? 'access.oauth_revoked' : 'access.key_revoked', k.id, { name: k.name });
  }

  /** Bearer bt_… → dono e escopos. null se desconhecido, revogado, vencido ou o usuário foi desativado. */
  async resolveBearer(token: string): Promise<{ actor: Actor; scopes: Scope[]; keyId: string } | null> {
    if (!/^bt_(pat|oat)_[\w-]{20,}$/.test(token)) return null;
    const k = await this.store.findByAccessHash(sha(token));
    const now = this.now();
    if (!k || k.revokedAt || (k.expiresAt && +k.expiresAt < now)) return null;
    const actor = await this.opts.resolveActor(k.userId);
    if (!actor) return null;
    if (!k.lastUsedAt || now - +k.lastUsedAt > 60_000) await this.store.saveKey({ ...k, lastUsedAt: new Date(now) });
    return { actor, scopes: k.scopes, keyId: k.id };
  }

  // ---------- OAuth 2.1 ----------

  async registerClient(body: { client_name?: string; redirect_uris?: string[]; token_endpoint_auth_method?: string }) {
    const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.slice(0, 10) : [];
    if (!uris.length || !uris.every((u) => typeof u === 'string' && u.length <= 500 && validRedirectUri(u))) {
      throw new OAuthError('invalid_redirect_uri', 'redirect_uris: use https, http://localhost ou um esquema de app');
    }
    const name = String(body.client_name ?? 'Cliente MCP').slice(0, 80);
    const client = { clientId: `btc_${rand(16)}`, name, redirectUris: uris, createdAt: new Date(this.now()) };
    await this.store.saveClient(client);
    // Clientes públicos (apps nativos e CLIs): sem segredo, protegidos por PKCE.
    return {
      client_id: client.clientId, client_name: name, redirect_uris: uris, client_id_issued_at: Math.floor(this.now() / 1000),
      token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
    };
  }

  async authorizeRequest(q: Record<string, string | undefined>) {
    const client = q.client_id ? await this.store.getClient(q.client_id) : null;
    if (!client) throw new OAuthError('invalid_client', 'Cliente desconhecido; registre-o de novo');
    const redirect = q.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : undefined);
    if (!redirect || !client.redirectUris.some((r) => redirectMatches(r, redirect))) throw new OAuthError('invalid_request', 'redirect_uri não registrado');
    if (q.response_type !== 'code') throw new OAuthError('unsupported_response_type', 'Use response_type=code');
    if (q.code_challenge_method !== 'S256' || !/^[\w-]{43,128}$/.test(q.code_challenge ?? '')) throw new OAuthError('invalid_request', 'PKCE S256 é obrigatório');
    const pending = {
      id: rand(24), clientId: client.clientId, redirectUri: redirect, codeChallenge: q.code_challenge!, scopes: parseScopes(q.scope),
      state: q.state?.slice(0, 500) ?? null, resource: q.resource ?? null, expiresAt: new Date(this.now() + PENDING_TTL_MS),
    };
    await this.store.savePending(pending);
    return { id: pending.id, clientName: client.name, scopes: pending.scopes, redirectHost: new URL(redirect).host || new URL(redirect).protocol };
  }

  async pendingInfo(id: string) {
    const p = await this.store.getPending(id);
    if (!p || +p.expiresAt < this.now()) throw new OAuthError('invalid_request', 'Pedido de autorização expirado. Tente conectar de novo.');
    const c = await this.store.getClient(p.clientId);
    return { id, clientName: c?.name ?? '?', scopes: p.scopes, redirectHost: new URL(p.redirectUri).host || new URL(p.redirectUri).protocol };
  }

  async consent(actor: Actor, pendingId: string, approve: boolean) {
    this.guardUser(actor);
    const p = await this.store.getPending(pendingId);
    if (!p || +p.expiresAt < this.now()) throw new OAuthError('invalid_request', 'Pedido de autorização expirado. Tente conectar de novo.');
    await this.store.deletePending(pendingId);
    const target = new URL(p.redirectUri);
    if (p.state) target.searchParams.set('state', p.state);
    if (!approve) {
      target.searchParams.set('error', 'access_denied');
      return { redirectTo: target.toString() };
    }
    const code = rand();
    await this.store.saveCode({ hash: sha(code), clientId: p.clientId, userId: actor.id, redirectUri: p.redirectUri, codeChallenge: p.codeChallenge, scopes: p.scopes, expiresAt: new Date(this.now() + CODE_TTL_MS) });
    target.searchParams.set('code', code);
    return { redirectTo: target.toString() };
  }

  async exchangeCode(b: { code?: string; code_verifier?: string; client_id?: string; redirect_uri?: string }) {
    const c = b.code ? await this.store.takeCode(sha(b.code)) : null;
    if (!c || +c.expiresAt < this.now() || c.clientId !== b.client_id) throw new OAuthError('invalid_grant', 'Código inválido ou expirado');
    if (b.redirect_uri && !redirectMatches(c.redirectUri, b.redirect_uri)) throw new OAuthError('invalid_grant', 'redirect_uri diferente');
    const challenge = createHash('sha256').update(b.code_verifier ?? '').digest('base64url');
    if (challenge.length !== c.codeChallenge.length || !timingSafeEqual(Buffer.from(challenge), Buffer.from(c.codeChallenge))) {
      throw new OAuthError('invalid_grant', 'code_verifier não confere (PKCE)');
    }
    const client = await this.store.getClient(c.clientId);
    const actor = await this.opts.resolveActor(c.userId);
    if (!actor) throw new OAuthError('invalid_grant', 'Usuário inativo');
    const now = this.now();
    const access = `bt_oat_${rand()}`;
    const refresh = `bt_ort_${rand()}`;
    const key: AccessKey = {
      id: crypto.randomUUID(), userId: c.userId, kind: 'oauth', name: client?.name ?? 'Cliente MCP', clientId: c.clientId, clientName: client?.name ?? null,
      scopes: c.scopes, accessHash: sha(access), refreshHash: sha(refresh), prefix: access.slice(0, 14), createdAt: new Date(now), lastUsedAt: null,
      expiresAt: new Date(now + ACCESS_TTL_S * 1000), refreshExpiresAt: new Date(now + REFRESH_TTL_MS), revokedAt: null,
    };
    await this.store.saveKey(key);
    await this.log(actor, 'access.oauth_granted', key.id, { client: key.clientName, scopes: key.scopes });
    return this.tokenResponse(access, refresh, key.scopes);
  }

  async refresh(b: { refresh_token?: string; client_id?: string }) {
    const k = b.refresh_token ? await this.store.findByRefreshHash(sha(b.refresh_token)) : null;
    if (!k) {
      // Refresh já usado (rotacionado) = possível roubo: a autorização inteira é revogada.
      const reused = b.refresh_token ? await this.findRotated(b.refresh_token) : null;
      if (reused) await this.store.saveKey({ ...reused, revokedAt: new Date(this.now()) });
      throw new OAuthError('invalid_grant', 'Refresh token inválido');
    }
    if (k.revokedAt || (k.refreshExpiresAt && +k.refreshExpiresAt < this.now()) || k.clientId !== b.client_id) throw new OAuthError('invalid_grant', 'Refresh token inválido');
    if (!(await this.opts.resolveActor(k.userId))) throw new OAuthError('invalid_grant', 'Usuário inativo');
    const access = `bt_oat_${rand()}`;
    const refresh = `bt_ort_${rand()}`;
    const now = this.now();
    this.rotated.set(sha(b.refresh_token!), k.id);
    await this.store.saveKey({ ...k, accessHash: sha(access), refreshHash: sha(refresh), prefix: access.slice(0, 14), expiresAt: new Date(now + ACCESS_TTL_S * 1000), refreshExpiresAt: new Date(now + REFRESH_TTL_MS) });
    return this.tokenResponse(access, refresh, k.scopes);
  }

  // Últimos refresh tokens rotacionados (detecção de reuso); em memória, basta para a janela curta de ataque.
  private rotated = new Map<string, string>();
  private async findRotated(token: string) {
    const id = this.rotated.get(sha(token));
    return id ? this.store.getKey(id) : null;
  }

  private tokenResponse(access: string, refresh: string, scopes: Scope[]) {
    return { access_token: access, token_type: 'Bearer' as const, expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: scopes.join(' ') };
  }

  private async log(actor: Actor, action: string, id: string, after: Record<string, unknown>) {
    await this.audit.record({ at: new Date(this.now()), actor, action, entityType: 'access', entityId: id, before: null, after, changes: [], reason: null, via: 'web', ip: null });
  }
}

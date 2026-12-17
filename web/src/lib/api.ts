export type Status = 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
export type Role = 'SUPERADMIN' | 'ADMIN' | 'MODERATOR' | 'VIEWER';
export type Action = 'activate' | 'suspend' | 'inactivate' | 'reactivate';

export interface Address {
  cep: string;
  city: string;
  state: string;
  street: string;
  district: string;
  number: string;
  complement: string | null;
}

export interface Customer {
  id: string;
  name: string;
  cpf: string;
  phone: string;
  address: Address;
  fullAddress: string;
  status: Status;
  statusReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Session {
  actor: { id: string; name: string; role: Role; account?: string; channel?: Channel };
  roleLabel: string;
  permissions: string[];
  flags: Record<string, boolean>;
  plan: Plan;
  /** URL versionada da foto de perfil, ou null (mostra as iniciais). */
  avatar: string | null;
  /** E-mail para entrar por link; o superadmin não tem. */
  email: string | null;
}

export type Plan = 'FREE' | 'PRO' | 'ENTERPRISE';
export type Channel = 'stable' | 'default' | 'canary';
export const CHANNELS: Channel[] = ['stable', 'default', 'canary'];
export const PLANS: Plan[] = ['FREE', 'PRO', 'ENTERPRISE'];

export interface AuditEntry {
  id: string;
  at: string;
  actor: { name: string; role: Role };
  action: string;
  changes: string[];
  reason: string | null;
  via: string;
}

export interface FieldIssue {
  field: string;
  message: string;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly details: FieldIssue[] = []) {
    super(message);
  }
}

/** Prefixo do app (ex.: "/batech"): a SPA vive sempre na raiz do seu caminho. */
export const BASE = new URL('.', document.baseURI).pathname.replace(/\/$/, '');
export const url = (path: string) => `${BASE}${path}`;

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(url(path), {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(json.error ?? 'Falha na comunicação com o servidor', res.status, json.details ?? []);
  return json as T;
}

export const api = {
  version: () => req<{ version: string; commit: string; builtAt: string; environment: string }>('GET', '/api/version'),
  me: () => req<Session>('GET', '/api/auth/me'),
  login: (username: string, password: string) => req<Session | { mfaRequired: true; challenge: string }>('POST', '/api/auth/login', { username, password }),
  accessInfo: () => req<{ mcpUrl: string; serverName: string; allowed: boolean; scopes: string[] }>('GET', '/api/access/info'),
  accessKeys: () => req<AccessKey[]>('GET', '/api/access/keys'),
  createKey: (name: string, scopes: string[], expiresInDays: number | null) => req<{ token: string; key: AccessKey }>('POST', '/api/access/keys', { name, scopes, expiresInDays }),
  revokeKey: (id: string) => req('DELETE', `/api/access/keys/${id}`),
  oauthPending: (id: string) => req<{ id: string; clientName: string; scopes: string[]; redirectHost: string }>('GET', `/api/access/oauth/${id}`),
  oauthConsent: (id: string, approve: boolean) => req<{ redirectTo: string }>('POST', `/api/access/oauth/${id}`, { approve }),
  authOptions: () => req<{ magicLink: boolean }>('GET', '/api/auth/options'),
  requestMagicLink: (email: string) => req<{ ok: true }>('POST', '/api/auth/magic-link', { email }),
  verifyMagicLink: (token: string) => req<Session | { mfaRequired: true; challenge: string }>('POST', '/api/auth/magic-link/verify', { token }),
  setEmail: (email: string | null) => req<{ email: string | null }>('PUT', '/api/me/email', { email }),
  mfaLogin: (challenge: string, code: string) => req<Session>('POST', '/api/auth/mfa', { challenge, code }),
  mfaStatus: () => req<{ enabled: boolean; enabledAt: string | null; recoveryCodesLeft: number }>('GET', '/api/auth/mfa/status'),
  mfaEnroll: () => req<{ secret: string; otpauthUri: string; qr: string }>('POST', '/api/auth/mfa/enroll'),
  mfaConfirm: (code: string) => req<{ recoveryCodes: string[] }>('POST', '/api/auth/mfa/confirm', { code }),
  mfaDisable: (code: string) => req<{ ok: true }>('POST', '/api/auth/mfa/disable', { code }),
  logout: () => req('POST', '/api/auth/logout'),
  setAvatar: async (image: Blob): Promise<{ avatar: string | null }> => {
    const res = await fetch(url('/api/me/avatar'), { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': image.type }, body: image });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(json.error ?? 'Falha na comunicação com o servidor', res.status, json.details ?? []);
    return json;
  },
  removeAvatar: () => req<{ avatar: null }>('DELETE', '/api/me/avatar'),
  list: (q: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') p.set(k, String(v));
    return req<{ items: Customer[]; total: number; page: number; pageSize: number }>('GET', `/api/customers?${p}`);
  },
  stats: () => req<Record<Status, number>>('GET', '/api/customers/stats'),
  create: (body: unknown) => req<Customer>('POST', '/api/customers', body),
  update: (id: string, body: unknown) => req<Customer>('PUT', `/api/customers/${id}`, body),
  status: (id: string, action: Action, reason?: string) => req<Customer>('POST', `/api/customers/${id}/status`, { action, reason }),
  history: (id: string) => req<AuditEntry[]>('GET', `/api/customers/${id}/history`),
  system: () => req<SystemOverview>('GET', '/api/admin/system'),
  flags: () => req<FlagInfo[]>('GET', '/api/admin/flags'),
  setFlag: (key: string, userId: string | null, enabled: boolean | null) => req<FlagInfo[]>('PUT', `/api/admin/flags/${key}`, { userId, enabled }),
  users: () => req<{ id: string; username: string; name: string; role: Role; active: boolean; plan: Plan; trialPlan: Plan | null; trialEndsAt: string | null; createdBy: string | null; releaseChannel: Channel }[]>('GET', '/api/users'),
  setRollout: (key: string, stage: Channel, percent: number) => req<FlagInfo[]>('PUT', `/api/admin/flags/${key}/rollout`, { stage, percent }),
  setChannel: (accountId: string, channel: Channel) => req('PUT', `/api/admin/accounts/${accountId}/channel`, { channel }),
  billing: () => req<BillingOverview>('GET', '/api/billing'),
  checkout: (body: CheckoutBody) => req<CheckoutResult>('POST', '/api/billing/checkout', body),
  payment: (id: string) => req<{ paymentId: string; status: PaymentStatus; statusDetail: string | null }>('GET', `/api/billing/payments/${id}`),
  simulatePayment: (id: string) => req<{ status: PaymentStatus }>('POST', `/api/billing/payments/${id}/simulate`),
  billingSettings: () => req<{ settings: BillingSettings; provider: string }>('GET', '/api/admin/billing/settings'),
  saveBillingSettings: (s: Partial<BillingSettings>) => req<BillingSettings>('PUT', '/api/admin/billing/settings', s),
  payments: () => req<PaymentRow[]>('GET', '/api/admin/billing/payments'),
  grantTrial: (userId: string, plan: PaidPlan, days: number) => req('POST', '/api/admin/billing/trials', { userId, plan, days }),
  setPlan: (id: string, plan: Plan) => req('PUT', `/api/users/${id}/plan`, { plan }),
  exportUrl: url('/api/customers/export.csv'),
  cep: (cep: string) => req<{ street: string; district: string; city: string; state: string }>('GET', `/api/cep/${cep}`),
};


export const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

export interface FlagInfo {
  key: string;
  defaultEnabled: boolean;
  minPlan: Plan | null;
  stage: Channel;
  percent: number;
  provider: string;
  editable: boolean;
  overrides: { userId: string | null; enabled: boolean }[];
}

export interface DbNode {
  name: string;
  role: 'primary' | 'replica' | 'unknown';
  up: boolean;
  latencyMs: number | null;
  version?: string;
  connections?: number;
  maxConnections?: number;
  sizeBytes?: number;
  replicationLagSeconds?: number | null;
  replicas?: { client: string; state: string; lagBytes: number | null }[];
  error?: string;
}

export interface SystemOverview {
  status: 'ok' | 'degraded' | 'down';
  app: { version: string; commit: string; builtAt: string; environment: string; persistence: string; bun: string; hostname: string };
  container: { source: 'cgroup' | 'process'; cpuPercent: number | null; cpuLimitCores: number; memoryBytes: number; memoryLimitBytes: number | null; uptimeSeconds: number };
  databases: DbNode[];
  http: { windowSeconds: number; requests: number; errors5xx: number; p50Ms: number; p95Ms: number; topRoutes: { route: string; count: number }[] };
  at: string;
}

export type PaidPlan = Exclude<Plan, 'FREE'>;
export type PaymentStatus = 'pending' | 'approved' | 'rejected' | 'expired';

export interface BillingSettings {
  trial: { enabled: boolean; days: number; plan: PaidPlan };
  prices: Record<PaidPlan, number>;
}

export interface BillingOverview {
  provider: 'mercadopago' | 'fake' | 'disabled';
  publicKey: string | null;
  prices: Record<PaidPlan, number>;
  plan: Plan;
  effectivePlan: Plan;
  trial: { plan: Plan; endsAt: string } | null;
  canPurchase: boolean;
}

export interface CheckoutBody {
  plan: PaidPlan;
  method: 'pix' | 'card';
  payerEmail: string;
  card?: { token: string; paymentMethodId: string; installments: number; paymentTypeId?: 'credit_card' | 'debit_card' };
}

export interface CheckoutResult {
  paymentId: string;
  status: PaymentStatus;
  statusDetail: string | null;
  pix?: { qrCode: string; qrCodeBase64: string | null; ticketUrl: string | null };
  challengeUrl: string | null;
}

export interface PaymentRow {
  id: string;
  accountId: string;
  plan: PaidPlan;
  amountCents: number;
  method: 'pix' | 'card';
  status: PaymentStatus;
  statusDetail: string | null;
  provider: string;
  createdAt: string;
  approvedAt: string | null;
}

export const money = (cents: number, locale: string) =>
  new Intl.NumberFormat(locale, { style: 'currency', currency: 'BRL' }).format(cents / 100);

export interface AccessKey {
  id: string;
  kind: 'pat' | 'oauth';
  name: string;
  clientName: string | null;
  scopes: string[];
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

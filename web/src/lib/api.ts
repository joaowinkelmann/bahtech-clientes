import type { createApp } from '../../../src/app';
import type { FieldIssue } from '../../../src/Shared/Domain/DomainError';
import type { Role } from '../../../src/Identity/Domain/Role';
import type { Plan } from '../../../src/Billing/Domain/Plan';
import type { PaidPlan, PaymentStatus } from '../../../src/Billing/Domain/Billing';
import type { ReleaseChannel as Channel } from '../../../src/Flags/Domain/FeatureFlag';
import type { CustomerStatus as Status, StatusAction as Action } from '../../../src/Customers/Domain/CustomerStatus';

export type { FieldIssue, Role, Plan, PaidPlan, Channel, Status, Action, PaymentStatus };

type Routes = ReturnType<typeof createApp>['~Routes']['api'];
type Endpoint = { body: unknown; response: object };
type SuccessStatus<T> = T extends number ? `${T}` extends `2${number}` ? T : never : never;
// JSON.stringify serializa datas antes de a resposta chegar ao navegador.
type JsonResponse<T> = T extends Date ? string : T extends object ? { [K in keyof T]: JsonResponse<T[K]> } : T;
type Success<R extends Endpoint> = JsonResponse<
  Exclude<R['response'][SuccessStatus<keyof R['response']>], { error: string }>
>;

export type Customer = Success<Routes['customers'][':id']['get']>;
export type Address = Customer['address'];
export type CustomerBody = Routes['customers']['post']['body'];
export type Session = Success<Routes['auth']['me']['get']>;
export type AuditEntry = Success<Routes['customers'][':id']['history']['get']>[number];
export type SystemOverview = Success<Routes['admin']['system']['get']>;
export type DbNode = SystemOverview['databases'][number];
export type FlagInfo = Success<Routes['admin']['flags']['get']>[number];
export type BillingOverview = Success<Routes['billing']['get']>;
export type BillingSettings = Success<Routes['admin']['billing']['settings']['put']>;
export type CheckoutBody = Routes['billing']['checkout']['post']['body'];
export type CheckoutResult = Success<Routes['billing']['checkout']['post']>;
export type PaymentRow = Success<Routes['admin']['billing']['payments']['get']>[number];
export type AccessKey = Success<Routes['access']['keys']['get']>[number];

export const CHANNELS: Channel[] = ['stable', 'default', 'canary'];
export const PLANS: Plan[] = ['FREE', 'PRO', 'ENTERPRISE'];

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly details: FieldIssue[] = []) {
    super(message);
  }
}

/** Prefixo do app (ex.: "/batech"): a SPA vive sempre na raiz do seu caminho. */
export const BASE = new URL('.', document.baseURI).pathname.replace(/\/$/, '');
export const url = (path: string) => `${BASE}${path}`;

async function req<R extends Endpoint>(
  method: string,
  path: string,
  ...[body]: undefined extends R['body'] ? [body?: R['body']] : [body: R['body']]
): Promise<Success<R>> {
  const res = await fetch(url(path), {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as Success<R>;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(json.error ?? 'Falha na comunicação com o servidor', res.status, json.details ?? []);
  return json as Success<R>;
}

export const api = {
  version: () => req<Routes['version']['get']>('GET', '/api/version'),
  me: () => req<Routes['auth']['me']['get']>('GET', '/api/auth/me'),
  login: (email: string, password: string, portal: 'workspace' | 'platform' = 'workspace') => req<Routes['auth']['login']['post']>('POST', '/api/auth/login', { email, password, portal }),
  accessInfo: () => req<Routes['access']['info']['get']>('GET', '/api/access/info'),
  accessKeys: () => req<Routes['access']['keys']['get']>('GET', '/api/access/keys'),
  createKey: (name: string, scopes: string[], expiresInDays: number | null) => req<Routes['access']['keys']['post']>('POST', '/api/access/keys', { name, scopes, expiresInDays }),
  revokeKey: (id: string) => req<Routes['access']['keys'][':id']['delete']>('DELETE', `/api/access/keys/${id}`),
  oauthPending: (id: string) => req<Routes['access']['oauth'][':id']['get']>('GET', `/api/access/oauth/${id}`),
  oauthConsent: (id: string, approve: boolean) => req<Routes['access']['oauth'][':id']['post']>('POST', `/api/access/oauth/${id}`, { approve }),
  authOptions: () => req<Routes['auth']['options']['get']>('GET', '/api/auth/options'),
  requestTrial: (email: string) => req<Routes['auth']['trial']['post']>('POST', '/api/auth/trial', { email }),
  trialInvitation: (token: string) =>
    req<Routes['auth']['trial']['invitation']['post']>('POST', '/api/auth/trial/invitation', { token }),
  completeTrial: (body: Routes['auth']['trial']['complete']['post']['body']) =>
    req<Routes['auth']['trial']['complete']['post']>('POST', '/api/auth/trial/complete', body),
  requestMagicLink: (email: string) => req<Routes['auth']['magic-link']['post']>('POST', '/api/auth/magic-link', { email }),
  verifyMagicLink: (token: string) => req<Routes['auth']['magic-link']['verify']['post']>('POST', '/api/auth/magic-link/verify', { token }),
  requestEmailChange: (email: string, password: string) => req<Routes['me']['email']['put']>('PUT', '/api/me/email', { email, password }),
  confirmEmailChange: (token: string) => req<Routes['me']['email']['confirm']['post']>('POST', '/api/me/email/confirm', { token }),
  mfaLogin: (challenge: string, code: string) => req<Routes['auth']['mfa']['post']>('POST', '/api/auth/mfa', { challenge, code }),
  mfaStatus: () => req<Routes['auth']['mfa']['status']['get']>('GET', '/api/auth/mfa/status'),
  mfaEnroll: () => req<Routes['auth']['mfa']['enroll']['post']>('POST', '/api/auth/mfa/enroll'),
  mfaConfirm: (code: string) => req<Routes['auth']['mfa']['confirm']['post']>('POST', '/api/auth/mfa/confirm', { code }),
  mfaDisable: (code: string) => req<Routes['auth']['mfa']['disable']['post']>('POST', '/api/auth/mfa/disable', { code }),
  logout: () => req<Routes['auth']['logout']['post']>('POST', '/api/auth/logout'),
  setAvatar: async (image: Blob): Promise<Success<Routes['me']['avatar']['put']>> => {
    const res = await fetch(url('/api/me/avatar'), { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': image.type }, body: image });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(json.error ?? 'Falha na comunicação com o servidor', res.status, json.details ?? []);
    return json;
  },
  removeAvatar: () => req<Routes['me']['avatar']['delete']>('DELETE', '/api/me/avatar'),
  list: (q: Routes['customers']['get']['query']) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') p.set(k, String(v));
    return req<Routes['customers']['get']>('GET', `/api/customers?${p}`);
  },
  stats: () => req<Routes['customers']['stats']['get']>('GET', '/api/customers/stats'),
  create: (body: CustomerBody) => req<Routes['customers']['post']>('POST', '/api/customers', body),
  update: (id: string, body: CustomerBody) => req<Routes['customers'][':id']['put']>('PUT', `/api/customers/${id}`, body),
  status: (id: string, action: Action, reason?: string) => req<Routes['customers'][':id']['status']['post']>('POST', `/api/customers/${id}/status`, { action, reason }),
  history: (id: string) => req<Routes['customers'][':id']['history']['get']>('GET', `/api/customers/${id}/history`),
  system: () => req<Routes['admin']['system']['get']>('GET', '/api/admin/system'),
  flags: () => req<Routes['admin']['flags']['get']>('GET', '/api/admin/flags'),
  setFlag: (key: string, userId: string | null, enabled: boolean | null) => req<Routes['admin']['flags'][':key']['put']>('PUT', `/api/admin/flags/${key}`, { userId, enabled }),
  users: () => req<Routes['users']['get']>('GET', '/api/users'),
  setRollout: (key: string, stage: Channel, percent: number) => req<Routes['admin']['flags'][':key']['rollout']['put']>('PUT', `/api/admin/flags/${key}/rollout`, { stage, percent }),
  setChannel: (accountId: string, channel: Channel) => req<Routes['admin']['accounts'][':id']['channel']['put']>('PUT', `/api/admin/accounts/${accountId}/channel`, { channel }),
  billing: () => req<Routes['billing']['get']>('GET', '/api/billing'),
  checkout: (body: CheckoutBody) => req<Routes['billing']['checkout']['post']>('POST', '/api/billing/checkout', body),
  payment: (id: string) => req<Routes['billing']['payments'][':id']['get']>('GET', `/api/billing/payments/${id}`),
  simulatePayment: (id: string) => req<Routes['billing']['payments'][':id']['simulate']['post']>('POST', `/api/billing/payments/${id}/simulate`),
  billingSettings: () => req<Routes['admin']['billing']['settings']['get']>('GET', '/api/admin/billing/settings'),
  saveBillingSettings: (s: Routes['admin']['billing']['settings']['put']['body']) => req<Routes['admin']['billing']['settings']['put']>('PUT', '/api/admin/billing/settings', s),
  payments: () => req<Routes['admin']['billing']['payments']['get']>('GET', '/api/admin/billing/payments'),
  cashFlow: (month: Routes['admin']['billing']['cash-flow']['get']['query']['month']) =>
    req<Routes['admin']['billing']['cash-flow']['get']>('GET', `/api/admin/billing/cash-flow?${new URLSearchParams({ month })}`),
  grantTrial: (userId: string, plan: PaidPlan, days: number) => req<Routes['admin']['billing']['trials']['post']>('POST', '/api/admin/billing/trials', { userId, plan, days }),
  setPlan: (id: string, plan: Plan) => req<Routes['users'][':id']['plan']['put']>('PUT', `/api/users/${id}/plan`, { plan }),
  exportUrl: url('/api/customers/export.csv'),
  cep: (cep: string) => req<Routes['cep'][':cep']['get']>('GET', `/api/cep/${cep}`),
};


export const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

export const money = (cents: number, locale: string) =>
  new Intl.NumberFormat(locale, { style: 'currency', currency: 'BRL' }).format(cents / 100);

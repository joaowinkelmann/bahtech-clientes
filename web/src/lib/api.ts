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
  actor: { id: string; name: string; role: Role };
  roleLabel: string;
  permissions: string[];
}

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

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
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
  login: (username: string, password: string) => req<Session>('POST', '/api/auth/login', { username, password }),
  logout: () => req('POST', '/api/auth/logout'),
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
  cep: (cep: string) => req<{ street: string; district: string; city: string; state: string }>('GET', `/api/cep/${cep}`),
};

export const STATUS_LABEL: Record<Status, string> = {
  PENDING: 'Pendente',
  ACTIVE: 'Ativo',
  SUSPENDED: 'Suspenso',
  INACTIVE: 'Inativo',
};

export const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

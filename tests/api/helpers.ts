import { createApp } from '../../src/app';
import { buildContainer } from '../../src/container';
import type { CepLookup } from '../../src/Customers/Application/CepLookup';
import type { Mailer } from '../../src/Messaging/Domain/Email';
import { loadConfig } from '../../src/Shared/Infrastructure/Config';

export const SUPER = { username: 'root', password: 'super-senha-de-teste-123' };
const BASE = 'http://localhost';

export async function setup(overrides: { mailer?: Mailer; now?: () => Date } = {}) {
  process.env.PERSISTENCE = 'memory';
  process.env.SUPERADMIN_USERNAME = SUPER.username;
  process.env.SUPERADMIN_PASSWORD = SUPER.password;
  process.env.APP_VERSION = '1.2.3-test';
  process.env.PUBLIC_URL = 'http://localhost:8080';
  const fakeCep: CepLookup = {
    find: async (cep) =>
      cep.replace('-', '') === '90010150'
        ? { cep: '90010150', street: 'Rua dos Andradas', district: 'Centro Histórico', city: 'Porto Alegre', state: 'RS' }
        : null,
  };
  const c = await buildContainer(loadConfig(), { cep: fakeCep, ...overrides });
  const app = createApp(c, { webDist: '/nonexistent' });

  const call = async (method: string, path: string, opts: { body?: unknown; token?: string; headers?: Record<string, string> } = {}) => {
    const headers: Record<string, string> = { ...opts.headers };
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    const res = await app.handle(new Request(BASE + path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }));
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    return { status: res.status, json, headers: res.headers };
  };

  const login = async (username: string, password: string) => {
    const r = await call('POST', '/api/auth/login', { body: { username, password, issueToken: true, portal: username === SUPER.username ? 'platform' : 'workspace' } });
    if (r.status !== 200) throw new Error(`login ${username}: ${r.status} ${JSON.stringify(r.json)}`);
    return r.json.token as string;
  };

  return { c, app, call, login };
}

export const customerBody = {
  name: 'Maria da Silva',
  cpf: '529.982.247-25',
  phone: '(51) 92004-4576',
  address: { cep: '90010-150', city: 'Porto Alegre', state: 'RS', street: 'Rua dos Andradas', district: 'Centro Histórico', number: '1001', complement: null },
};

import { version as packageVersion } from '../../../package.json';

const env = (k: string, d?: string) => process.env[k] ?? d;

export interface Config {
  isProd: boolean;
  port: number;
  persistence: 'postgres' | 'memory';
  databaseUrl: string;
  replicaUrls: string[];
  metricsToken: string;
  flags: { provider: 'database' | 'flagd'; flagdHost: string; flagdPort: number };
  jwtSecret: string;
  /** Subcaminho público (ex.: /batech) quando atrás de proxy reverso; vazio = raiz. */
  basePath: string;
  trustProxy: boolean;
  /** URL pública completa (ex.: https://joaowinkelmann.com/batech): emissor OAuth e URLs do MCP. */
  publicUrl: string;
  mfa: { key: string; issuer: string; resetSuperadmin: boolean };
  /** E-mail transacional: log (imprime no log; dev/demo), resend (API HTTP) ou disabled (sem magic link). */
  mail: { provider: 'log' | 'resend' | 'disabled'; from: string; resendApiKey: string; magicLinkMinutes: number };
  payments: { provider: 'mercadopago' | 'fake' | 'disabled'; accessToken: string; publicKey: string; webhookSecret: string };
  jwtTtlMinutes: number;
  superAdmin: { username: string; password: string };
  corsOrigins: string[];
  cepProviderUrl: string;
  version: { version: string; commit: string; builtAt: string; environment: string };
}

export function loadConfig(): Config {
  const isProd = env('NODE_ENV') === 'production';
  const jwtSecret = env('JWT_SECRET', isProd ? '' : 'dev-only-secret-change-me-dev-only-secret')!;
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET deve ter pelo menos 32 caracteres');
  return {
    isProd,
    port: Number(env('PORT', '8080')),
    persistence: env('PERSISTENCE', 'postgres') === 'memory' ? 'memory' : 'postgres',
    databaseUrl: env('DATABASE_URL', 'postgresql://bahtech:bahtech@localhost:5432/bahtech')!,
    jwtSecret,
    publicUrl: (env('PUBLIC_URL', '') || `http://localhost:${env('PORT', '8080')}${(env('BASE_PATH', '') ?? '').replace(/\/+$/, '')}`).replace(/\/+$/, ''),
    trustProxy: env('TRUST_PROXY', 'false') === 'true',
    basePath: (env('BASE_PATH', '') ?? '').replace(/\/+$/, ''),
    replicaUrls: (env('DATABASE_REPLICA_URLS', '') ?? '').split(',').filter(Boolean),
    metricsToken: env('METRICS_TOKEN', '')!,
    flags: {
      provider: env('FLAG_PROVIDER', 'database') === 'flagd' ? 'flagd' : 'database',
      flagdHost: env('FLAGD_HOST', 'localhost')!,
      flagdPort: Number(env('FLAGD_PORT', '8013')),
    },
    payments: (() => {
      const accessToken = env('MP_ACCESS_TOKEN', '')!;
      const requested = env('PAYMENTS_PROVIDER', accessToken ? 'mercadopago' : isProd ? 'disabled' : 'fake');
      // O gateway fake aprova tudo: jamais em produção.
      // Exceção explícita para ambientes de demonstração públicos: PAYMENTS_ALLOW_FAKE=true.
      const fakeOk = !isProd || env('PAYMENTS_ALLOW_FAKE', 'false') === 'true';
      const provider = requested === 'mercadopago' && accessToken ? 'mercadopago' : requested === 'fake' && fakeOk ? 'fake' : 'disabled';
      return { provider, accessToken, publicKey: env('MP_PUBLIC_KEY', '')!, webhookSecret: env('MP_WEBHOOK_SECRET', '')! } as const;
    })(),
    mail: (() => {
      const resendApiKey = env('RESEND_API_KEY', '')!;
      const requested = env('MAIL_PROVIDER', resendApiKey ? 'resend' : isProd ? 'disabled' : 'log')!;
      const provider = (['log', 'resend', 'disabled'].includes(requested) ? requested : 'disabled') as 'log' | 'resend' | 'disabled';
      if (provider === 'resend' && !resendApiKey) throw new Error('MAIL_PROVIDER=resend exige RESEND_API_KEY');
      return {
        provider,
        from: env('MAIL_FROM', 'Bahtech Clientes <nao-responda@bahtech.local>')!,
        resendApiKey,
        magicLinkMinutes: Number(env('MAGIC_LINK_TTL_MINUTES', '15')),
      };
    })(),
    mfa: {
      // Chave de cifragem dos segredos TOTP. Sem ela, deriva do JWT_SECRET (trocar o JWT_SECRET invalida o MFA).
      key: env('MFA_ENCRYPTION_KEY', '') || jwtSecret,
      issuer: env('MFA_ISSUER', 'Bahtech Clientes')!,
      // Break-glass: SUPERADMIN_MFA_RESET=true no boot remove o MFA do superadmin (quem tem o .env já tem a senha).
      resetSuperadmin: env('SUPERADMIN_MFA_RESET', 'false') === 'true',
    },
    jwtTtlMinutes: Number(env('JWT_TTL_MINUTES', '480')),
    superAdmin: { username: env('SUPERADMIN_USERNAME', '')!, password: env('SUPERADMIN_PASSWORD', '')! },
    corsOrigins: (env('CORS_ORIGINS', '') ?? '').split(',').filter(Boolean),
    cepProviderUrl: env('CEP_PROVIDER_URL', 'https://viacep.com.br/ws')!,
    version: {
      version: env('APP_VERSION', packageVersion)!,
      commit: env('GIT_SHA', 'local')!.slice(0, 7),
      builtAt: env('BUILD_TIME', new Date().toISOString())!,
      environment: env('APP_ENV', isProd ? 'production' : 'development')!,
    },
  };
}

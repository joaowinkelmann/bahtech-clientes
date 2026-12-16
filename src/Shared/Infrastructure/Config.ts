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
      const provider = requested === 'mercadopago' && accessToken ? 'mercadopago' : requested === 'fake' && !isProd ? 'fake' : 'disabled';
      return { provider, accessToken, publicKey: env('MP_PUBLIC_KEY', '')!, webhookSecret: env('MP_WEBHOOK_SECRET', '')! } as const;
    })(),
    jwtTtlMinutes: Number(env('JWT_TTL_MINUTES', '480')),
    superAdmin: { username: env('SUPERADMIN_USERNAME', '')!, password: env('SUPERADMIN_PASSWORD', '')! },
    corsOrigins: (env('CORS_ORIGINS', '') ?? '').split(',').filter(Boolean),
    cepProviderUrl: env('CEP_PROVIDER_URL', 'https://viacep.com.br/ws')!,
    version: {
      version: env('APP_VERSION', 'dev')!,
      commit: env('GIT_SHA', 'local')!.slice(0, 7),
      builtAt: env('BUILD_TIME', new Date().toISOString())!,
      environment: env('APP_ENV', isProd ? 'production' : 'development')!,
    },
  };
}

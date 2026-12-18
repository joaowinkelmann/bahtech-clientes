import { DrizzleAuditLog } from './Audit/Infrastructure/DrizzleAuditLog';
import { InMemoryAuditLog } from './Audit/Infrastructure/InMemoryAuditLog';
import type { AuditLog } from './Audit/Domain/AuditEntry';
import { CachedCepLookup, type CepLookup } from './Customers/Application/CepLookup';
import { CustomerService } from './Customers/Application/CustomerService';
import { DrizzleCustomerRepository } from './Customers/Infrastructure/DrizzleCustomerRepository';
import { InMemoryCustomerRepository } from './Customers/Infrastructure/InMemoryCustomerRepository';
import { ViaCepLookup } from './Customers/Infrastructure/ViaCepLookup';
import { AuthService } from './Identity/Application/AuthService';
import { UserService } from './Identity/Application/UserService';
import { DrizzleUserRepository } from './Identity/Infrastructure/DrizzleUserRepository';
import { InMemoryUserRepository } from './Identity/Infrastructure/InMemoryUserRepository';
import { MfaService } from './Identity/Application/MfaService';
import { InMemoryMfaStore } from './Identity/Infrastructure/InMemoryMfaStore';
import { DrizzleMfaStore } from './Identity/Infrastructure/DrizzleMfaStore';
import type { MfaStore } from './Identity/Domain/Mfa';
import type { MagicLinkStore } from './Identity/Domain/MagicLink';
import type { UserRepository } from './Identity/Domain/User';
import { AvatarService } from './Identity/Application/AvatarService';
import { MagicLinkService } from './Identity/Application/MagicLinkService';
import { TrialSignupService } from './Identity/Application/TrialSignupService';
import type { TrialSignupStore } from './Identity/Domain/TrialSignup';
import { InMemoryTrialSignupStore } from './Identity/Infrastructure/InMemoryTrialSignupStore';
import { DrizzleTrialSignupStore } from './Identity/Infrastructure/DrizzleTrialSignupStore';
import { InMemoryMagicLinkStore } from './Identity/Infrastructure/InMemoryMagicLinkStore';
import { DrizzleMagicLinkStore } from './Identity/Infrastructure/DrizzleMagicLinkStore';
import { EmailOutbox } from './Messaging/Application/EmailOutbox';
import type { Mailer } from './Messaging/Domain/Email';
import { DisabledMailer, LogMailer, ResendMailer } from './Messaging/Infrastructure/Mailers';
import { InMemoryOutboxStore } from './Messaging/Infrastructure/InMemoryOutboxStore';
import { DrizzleOutboxStore } from './Messaging/Infrastructure/DrizzleOutboxStore';
import { InMemoryAvatarStore } from './Identity/Infrastructure/InMemoryAvatarStore';
import { DrizzleAvatarStore } from './Identity/Infrastructure/DrizzleAvatarStore';
import { FlagdProvider } from '@openfeature/flagd-provider';
import { FlagService } from './Flags/Application/FlagService';
import { DrizzleFlagStore } from './Flags/Infrastructure/DrizzleFlagStore';
import { InMemoryFlagStore } from './Flags/Infrastructure/InMemoryFlagStore';
import { startPostgresFlagBus } from './Flags/Infrastructure/PostgresFlagBus';
import { RequestMetrics } from './System/Application/RequestMetrics';
import { SystemService } from './System/Application/SystemService';
import { CgroupProbe } from './System/Infrastructure/CgroupProbe';
import { PostgresProbe } from './System/Infrastructure/PostgresProbe';
import { BillingService } from './Billing/Application/BillingService';
import type { PaymentGateway } from './Billing/Domain/Billing';
import { DisabledPaymentGateway } from './Billing/Infrastructure/DisabledPaymentGateway';
import { DrizzleBillingRepository } from './Billing/Infrastructure/DrizzleBillingRepository';
import { FakePaymentGateway } from './Billing/Infrastructure/FakePaymentGateway';
import { InMemoryBillingRepository } from './Billing/Infrastructure/InMemoryBillingRepository';
import { MercadoPagoGateway } from './Billing/Infrastructure/MercadoPagoGateway';
import { AccessService } from './Access/Application/AccessService';
import { DrizzleAccessStore } from './Access/Infrastructure/DrizzleAccessStore';
import { InMemoryAccessStore } from './Access/Infrastructure/InMemoryAccessStore';
import type { Config } from './Shared/Infrastructure/Config';
import { createDb } from './Shared/Infrastructure/Database';

export interface Container {
  config: Config;
  customers: CustomerService;
  users: UserService;
  auth: AuthService;
  audit: AuditLog;
  cep: CepLookup;
  flags: FlagService;
  billing: BillingService;
  mfa: MfaService;
  avatars: AvatarService;
  outbox: EmailOutbox;
  magicLinks: MagicLinkService;
  trialSignup: TrialSignupService;
  access: AccessService;
  gateway: PaymentGateway;
  system: SystemService;
  metrics: RequestMetrics;
  ping: () => Promise<boolean>;
  close: () => Promise<void>;
}

/** Composition root: liga portas a adaptadores conforme PERSISTENCE. */
export async function buildContainer(config: Config, overrides: { cep?: CepLookup; mailer?: Mailer; now?: () => Date } = {}): Promise<Container> {
  const metrics = new RequestMetrics();
  // flagd: flags como código (flags/flags.flagd.json), versionadas no git e entregues pelo sidecar.
  const flagProvider = () =>
    config.flags.provider === 'flagd'
      ? new FlagdProvider({ host: config.flags.flagdHost, port: config.flags.flagdPort, resolverType: 'rpc' })
      : undefined;
  const cgroup = new CgroupProbe();
  const info = { ...config.version, persistence: config.persistence };
  const p = config.payments;
  const gateway: PaymentGateway =
    p.provider === 'mercadopago' ? new MercadoPagoGateway(p.accessToken, p.publicKey)
    : p.provider === 'fake' ? new FakePaymentGateway()
    : new DisabledPaymentGateway();
  const cep = new CachedCepLookup(overrides.cep ?? new ViaCepLookup(config.cepProviderUrl));
  const mailer: Mailer =
    overrides.mailer ??
    (config.mail.provider === 'resend' ? new ResendMailer(config.mail.resendApiKey, config.mail.from)
      : config.mail.provider === 'log' ? new LogMailer()
      : new DisabledMailer());
  const magic = (users: UserRepository, store: MagicLinkStore, outbox: EmailOutbox, audit: AuditLog, auth: AuthService) =>
    new MagicLinkService(users, store, outbox, audit, (id) => auth.resolve(id), { publicUrl: config.publicUrl, minutes: config.mail.magicLinkMinutes, now: overrides.now });
  const trialSignup = (users: UserRepository, store: TrialSignupStore, outbox: EmailOutbox, audit: AuditLog, billing: BillingService, auth: AuthService) =>
    new TrialSignupService(users, store, outbox, audit, {
      publicUrl: config.publicUrl, minutes: config.mail.magicLinkMinutes, reservedEmail: auth.superAdminEmail,
      policy: () => config.mail.provider === 'disabled' ? Promise.resolve(null) : billing.publicTrial(),
    });
  const emailChange = (outbox: EmailOutbox) => mailer.name === 'disabled' ? undefined : {
    outbox, publicUrl: config.publicUrl, minutes: config.mail.magicLinkMinutes, now: overrides.now,
  };
  if (config.persistence === 'memory') {
    const audit = new InMemoryAuditLog();
    const userRepo = new InMemoryUserRepository();
    const auth = await AuthService.create(userRepo, audit, { superAdmin: config.superAdmin, now: overrides.now });
    const billing = new BillingService(new InMemoryBillingRepository(), userRepo, gateway, audit);
    const flags = new FlagService(new InMemoryFlagStore(), audit, flagProvider());
    const mfa = await buildMfa(new InMemoryMfaStore(), audit, config);
    const access = new AccessService(new InMemoryAccessStore(), audit, { resolveActor: (id) => auth.resolve(id) });
    const outbox = new EmailOutbox(new InMemoryOutboxStore(), mailer);
    const customers = new CustomerService(new InMemoryCustomerRepository(), audit);
    return {
      access,
      mfa,
      avatars: new AvatarService(new InMemoryAvatarStore(), audit),
      outbox,
      magicLinks: magic(userRepo, new InMemoryMagicLinkStore(), outbox, audit, auth),
      trialSignup: trialSignup(userRepo, new InMemoryTrialSignupStore(userRepo), outbox, audit, billing, auth),
      billing,
      gateway,
      config,
      audit,
      cep,
      auth,
      customers,
      flags,
      metrics,
      system: new SystemService({ container: () => cgroup.sample(), databases: async () => [] }, metrics, info),
      users: new UserService(userRepo, audit, { reserved: [auth.superAdminEmail], emailChange: emailChange(outbox), trialPolicy: () => billing.signupTrial(), onEntitlementChange: () => flags.emit(null) }),
      ping: async () => true,
      close: async () => {},
    };
  }
  const { db, pool } = createDb(config.databaseUrl);
  const audit = new DrizzleAuditLog(db);
  const userRepo = new DrizzleUserRepository(db);
  const auth = await AuthService.create(userRepo, audit, { superAdmin: config.superAdmin, now: overrides.now });
  const pg = new PostgresProbe(config.databaseUrl, config.replicaUrls);
  const billing = new BillingService(new DrizzleBillingRepository(db), userRepo, gateway, audit);
  const flags = new FlagService(new DrizzleFlagStore(db), audit, flagProvider());
  const mfa = await buildMfa(new DrizzleMfaStore(db), audit, config);
  const stopBus = await startPostgresFlagBus(config.databaseUrl, flags, (payload) => pool.query('SELECT pg_notify($1, $2)', ['bahtech_flags', payload]));
  const access = new AccessService(new DrizzleAccessStore(db), audit, { resolveActor: (id) => auth.resolve(id) });
  const outbox = new EmailOutbox(new DrizzleOutboxStore(db), mailer);
  const customers = new CustomerService(new DrizzleCustomerRepository(db), audit);
  if (config.mail.provider !== 'disabled') outbox.start();
  return {
    access,
    mfa,
    avatars: new AvatarService(new DrizzleAvatarStore(db), audit),
    outbox,
    magicLinks: magic(userRepo, new DrizzleMagicLinkStore(db), outbox, audit, auth),
    trialSignup: trialSignup(userRepo, new DrizzleTrialSignupStore(db), outbox, audit, billing, auth),
    billing,
    gateway,
    config,
    flags,
    metrics,
    system: new SystemService({ container: () => cgroup.sample(), databases: () => pg.status() }, metrics, info),
    audit,
    cep,
    auth,
    customers,
    users: new UserService(userRepo, audit, { reserved: [auth.superAdminEmail], emailChange: emailChange(outbox), trialPolicy: () => billing.signupTrial(), onEntitlementChange: () => flags.emit(null) }),
    ping: async () => (await pool.query('SELECT 1')).rowCount === 1,
    close: async () => {
      outbox.stop();
      await stopBus();
      await pg.close();
      await pool.end();
    },
  };
}

async function buildMfa(store: MfaStore, audit: AuditLog, config: Config) {
  if (config.mfa.resetSuperadmin) {
    await store.remove('superadmin');
    console.warn('SUPERADMIN_MFA_RESET=true: MFA do superadmin removido. Tire a variável do .env.');
  }
  return new MfaService(store, audit, { key: config.mfa.key, issuer: config.mfa.issuer });
}

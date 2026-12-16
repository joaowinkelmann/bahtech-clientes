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
import type { Config } from './Shared/Infrastructure/Config';
import { createDb } from './Shared/Infrastructure/Database';

export interface Container {
  config: Config;
  customers: CustomerService;
  users: UserService;
  auth: AuthService;
  audit: AuditLog;
  cep: CepLookup;
  ping: () => Promise<boolean>;
  close: () => Promise<void>;
}

/** Composition root: liga portas a adaptadores conforme PERSISTENCE. */
export async function buildContainer(config: Config, overrides: { cep?: CepLookup } = {}): Promise<Container> {
  const cep = new CachedCepLookup(overrides.cep ?? new ViaCepLookup(config.cepProviderUrl));
  if (config.persistence === 'memory') {
    const audit = new InMemoryAuditLog();
    const userRepo = new InMemoryUserRepository();
    const auth = await AuthService.create(userRepo, audit, { superAdmin: config.superAdmin });
    return {
      config,
      audit,
      cep,
      auth,
      customers: new CustomerService(new InMemoryCustomerRepository(), audit),
      users: new UserService(userRepo, audit, { reserved: [config.superAdmin.username] }),
      ping: async () => true,
      close: async () => {},
    };
  }
  const { db, pool } = createDb(config.databaseUrl);
  const audit = new DrizzleAuditLog(db);
  const userRepo = new DrizzleUserRepository(db);
  const auth = await AuthService.create(userRepo, audit, { superAdmin: config.superAdmin });
  return {
    config,
    audit,
    cep,
    auth,
    customers: new CustomerService(new DrizzleCustomerRepository(db), audit),
    users: new UserService(userRepo, audit, { reserved: [config.superAdmin.username] }),
    ping: async () => (await pool.query('SELECT 1')).rowCount === 1,
    close: () => pool.end(),
  };
}

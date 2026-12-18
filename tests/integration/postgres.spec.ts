import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { DrizzleAuditLog } from '../../src/Audit/Infrastructure/DrizzleAuditLog';
import { Customer } from '../../src/Customers/Domain/Customer';
import type { CustomerRepository } from '../../src/Customers/Domain/CustomerRepository';
import { DrizzleCustomerRepository } from '../../src/Customers/Infrastructure/DrizzleCustomerRepository';
import { InMemoryCustomerRepository } from '../../src/Customers/Infrastructure/InMemoryCustomerRepository';
import { Role } from '../../src/Identity/Domain/Role';
import { AccessService } from '../../src/Access/Application/AccessService';
import { DrizzleAccessStore } from '../../src/Access/Infrastructure/DrizzleAccessStore';
import { FlagService } from '../../src/Flags/Application/FlagService';
import { DrizzleFlagStore } from '../../src/Flags/Infrastructure/DrizzleFlagStore';
import { startPostgresFlagBus } from '../../src/Flags/Infrastructure/PostgresFlagBus';
import { BillingService } from '../../src/Billing/Application/BillingService';
import { DrizzleBillingRepository } from '../../src/Billing/Infrastructure/DrizzleBillingRepository';
import { DrizzleTrialSignupStore } from '../../src/Identity/Infrastructure/DrizzleTrialSignupStore';
import { FakePaymentGateway } from '../../src/Billing/Infrastructure/FakePaymentGateway';
import { DrizzleUserRepository } from '../../src/Identity/Infrastructure/DrizzleUserRepository';
import { UserService } from '../../src/Identity/Application/UserService';
import { DrizzleMagicLinkStore } from '../../src/Identity/Infrastructure/DrizzleMagicLinkStore';
import { DrizzleOutboxStore } from '../../src/Messaging/Infrastructure/DrizzleOutboxStore';
import { createDb } from '../../src/Shared/Infrastructure/Database';
import { migrate } from '../../src/Shared/Infrastructure/Migrate';
import { validInput } from '../unit/Customers/Customer.spec';

// Roda só com TEST_DATABASE_URL (no CI: Postgres descartável). Localmente: ver README.
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

let db: ReturnType<typeof createDb>;
const now = new Date('2026-12-16T12:00:00Z');
const mk = (id: string, name: string, cpf: string) => Customer.register({ ...validInput, name, cpf }, { id, now });
const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

d('Postgres', () => {
  beforeAll(async () => {
    await migrate(url!, undefined, () => {});
    db = createDb(url!);
  });
  afterAll(async () => db?.pool.end());

  // Contrato: as duas implementações do repositório se comportam igual.
  for (const [label, make] of [
    ['InMemory', () => new InMemoryCustomerRepository()],
    ['Drizzle', () => new DrizzleCustomerRepository(db.db)],
  ] as [string, () => CustomerRepository][]) {
    describe(`CustomerRepository (${label})`, () => {
      let repo: CustomerRepository;
      beforeEach(async () => {
        await db.pool.query('TRUNCATE customers');
        repo = make();
        await repo.save(mk(ID(1), 'José Antônio', '52998224725'));
        await repo.save(mk(ID(2), 'Maria Joséfa', '11144477735'));
        const c = mk(ID(3), 'Zeca Inativo', '39053344705');
        c.inactivate('Encerrou contrato', now);
        await repo.save(c);
      });

      it('busca por nome ignorando acento e caixa', async () => {
        expect((await repo.list({ name: 'JOSE' })).items.map((c) => c.name)).toEqual(['José Antônio', 'Maria Joséfa']);
      });
      it('busca por CPF parcial', async () => {
        expect((await repo.list({ cpf: '444777' })).items.map((c) => c.id)).toEqual([ID(2)]);
      });
      it('trata % e _ como literais', async () => {
        expect((await repo.list({ name: '%' })).total).toBe(0);
      });
      it('esconde inativos por padrão', async () => {
        expect((await repo.list({})).total).toBe(2);
        expect((await repo.list({ includeInactive: true })).total).toBe(3);
        expect((await repo.list({ status: 'INACTIVE' })).total).toBe(1);
      });
      it('upsert, findByCpf e contagem', async () => {
        const c = (await repo.findById(ID(1)))!;
        c.activate(now);
        await repo.save(c);
        expect((await repo.findByCpf('52998224725'))!.status).toBe('ACTIVE');
        expect(await repo.countByStatus()).toEqual({ PENDING: 1, ACTIVE: 1, SUSPENDED: 0, INACTIVE: 1 });
      });
    });
  }

  describe('audit_log', () => {
    it('é append-only, mas permite redação LGPD', async () => {
      const log = new DrizzleAuditLog(db.db);
      await log.record({
        at: now, actor: { id: 'x', name: 'x', role: Role.Admin }, action: 'customer.created', entityType: 'customer',
        entityId: 'e1', before: null, after: { name: 'Fulano' }, changes: [], reason: null, via: 'api', ip: null,
      });
      await expect(db.pool.query("DELETE FROM audit_log WHERE entity_id = 'e1'")).rejects.toThrow(/append-only/);
      await expect(db.pool.query("UPDATE audit_log SET action = 'x' WHERE entity_id = 'e1'")).rejects.toThrow(/redação/);
      await log.redact('customer', 'e1');
      const [e] = await log.list({ entityId: 'e1' });
      expect(e.after).toBeNull();
    });
  });

  it('o banco recusa CPF fora do formato mesmo sem passar pelo domínio', async () => {
    await expect(
      db.pool.query(`INSERT INTO customers (id,name,cpf,phone,cep,city,state,street,district,number,status)
        VALUES ('${ID(9)}','x','123','51999999999','90010150','a','RS','b','c','1','PENDING')`),
    ).rejects.toThrow(/customers_cpf_digits/);
  });

  it('persiste a avaliação e isola a carteira por ambiente', async () => {
    const signup = new DrizzleTrialSignupStore(db.db);
    const accountId = crypto.randomUUID();
    const otherId = crypto.randomUUID();
    const hash = 'a'.repeat(64);
    const invite = { hash, email: 'trial-pg@example.org', createdAt: now, expiresAt: new Date(+now + 900_000) };
    expect(await signup.invite(invite, new Date(+now - 60_000))).toBe(true);
    expect(await signup.invite({ ...invite, hash: 'b'.repeat(64) }, new Date(+now - 60_000))).toBe(false);
    const record = { id: accountId, name: 'Conta', role: Role.Admin, selfService: true, passwordHash: '', active: true,
      plan: 'FREE', trialPlan: 'PRO', trialEndsAt: new Date(+now + 86_400_000), createdBy: null, releaseChannel: 'default', createdAt: now, lastLoginAt: null } as const;
    expect(await signup.complete(hash, now, record)).toMatchObject({ email: invite.email, selfService: true });
    expect(await signup.complete(hash, now, { ...record, id: otherId, })).toBeNull();

    const customers = new DrizzleCustomerRepository(db.db);
    const customer = Customer.register(validInput, { id: crypto.randomUUID(), now, workspace: accountId });
    await customers.save(customer);
    expect((await customers.findByCpf(customer.cpf.value, accountId))?.id).toBe(customer.id);
    expect((await customers.findByCpf(customer.cpf.value, null))?.id).not.toBe(customer.id);

  });

  it('cobrança: trial, checkout Pix e upgrade persistidos (conta + usuários dela)', async () => {
    await db.pool.query('TRUNCATE payments, billing_settings, users CASCADE');
    const users = new DrizzleUserRepository(db.db);
    const audit = new DrizzleAuditLog(db.db);
    const gw = new FakePaymentGateway();
    const billing = new BillingService(new DrizzleBillingRepository(db.db), users, gw, audit, () => now);
    const svc = new UserService(users, audit, { trialPolicy: () => billing.signupTrial() });
    const root = { id: 'superadmin', name: 'root', role: Role.SuperAdmin };
    await billing.updateSettings(root, { trial: { enabled: true, days: 10, plan: 'ENTERPRISE' } });
    expect((await billing.settings(root)).trial).toEqual({ enabled: true, days: 10, plan: 'ENTERPRISE' });
    const acc = await svc.create(root, { email: 'conta.pg@example.test', name: 'Conta', password: 'senha-forte-123', role: Role.Admin });
    expect(acc.trialPlan).toBe('ENTERPRISE');
    const owner = { id: acc.id, name: 'Conta', role: Role.Admin };
    const mod = await svc.create(owner, { email: 'mod.pg@example.test', name: 'Mod', password: 'senha-forte-123', role: Role.Moderator });
    expect(mod.createdBy).toBe(acc.id);
    const r = await billing.checkout(owner, { plan: 'PRO', method: 'pix', payerEmail: 'f@conta.com' });
    gw.settle(r.providerOrderId, 'approved');
    await billing.handleNotification(r.providerOrderId);
    await billing.handleNotification(r.providerOrderId);
    expect((await users.findById(mod.id))!.plan).toBe('PRO');
    expect((await billing.payments(root))[0]).toMatchObject({ status: 'approved', amountCents: 4990 });
    const { rows } = await db.pool.query("SELECT count(*)::int n FROM audit_log WHERE action = 'billing.upgraded'");
    expect(rows[0].n).toBeGreaterThanOrEqual(1);
  });

  it('rollout persistido e avisado às outras réplicas via LISTEN/NOTIFY', async () => {
    await db.pool.query('TRUNCATE feature_flag_rollouts');
    const audit = new DrizzleAuditLog(db.db);
    const a = new FlagService(new DrizzleFlagStore(db.db), audit);
    const b = new FlagService(new DrizzleFlagStore(db.db), audit);
    const notify = (p: string) => db.pool.query('SELECT pg_notify($1, $2)', ['bahtech_flags', p]);
    const stopA = await startPostgresFlagBus(url!, a, notify);
    const stopB = await startPostgresFlagBus(url!, b, notify);
    const got = new Promise<string | null>((res) => b.onChange((e) => e.remote && res(e.key)));
    const root = { id: 'superadmin', name: 'root', role: Role.SuperAdmin };
    await a.setRollout(root, 'ui.compact_table', { stage: 'canary', percent: 25 });
    expect(await Promise.race([got, Bun.sleep(3000).then(() => 'timeout')])).toBe('ui.compact_table');
    expect((await b.list(root)).find((f) => f.key === 'ui.compact_table')).toMatchObject({ stage: 'canary', percent: 25 });
    await stopA();
    await stopB();
  });

  it('acesso MCP: API key e OAuth com PKCE persistidos (só hashes no banco)', async () => {
    await db.pool.query('TRUNCATE access_keys, oauth_codes, oauth_pending, oauth_clients CASCADE');
    const users = new DrizzleUserRepository(db.db);
    const audit = new DrizzleAuditLog(db.db);
    const root = { id: 'superadmin', name: 'root', role: Role.SuperAdmin };
    const u = await new UserService(users, audit).create(root, { email: `mcp.${Date.now()}@example.test`, name: 'MCP', password: 'senha-forte-123', role: Role.Admin });
    const actor = { id: u.id, name: u.name, role: Role.Admin };
    const svc = new AccessService(new DrizzleAccessStore(db.db), audit, { resolveActor: async (id) => (id === u.id ? actor : null) });
    const { token } = await svc.createKey(actor, { name: 'pg', scopes: ['customers.read'], expiresInDays: 7 });
    expect((await svc.resolveBearer(token))?.actor.id).toBe(u.id);
    const { rows } = await db.pool.query('SELECT access_hash FROM access_keys');
    expect(JSON.stringify(rows)).not.toContain(token);
    const c = await svc.registerClient({ client_name: 'Cursor', redirect_uris: ['cursor://anysphere.cursor-retrieval/oauth/callback'] });
    const verifier = 'x'.repeat(50);
    const { createHash } = await import('node:crypto');
    const req = await svc.authorizeRequest({ response_type: 'code', client_id: c.client_id, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
    const code = new URL((await svc.consent(actor, req.id, true)).redirectTo).searchParams.get('code')!;
    const t = await svc.exchangeCode({ code, code_verifier: verifier, client_id: c.client_id });
    expect((await svc.resolveBearer(t.access_token))?.scopes).toEqual(['customers.read', 'customers.write']);
    await expect(svc.exchangeCode({ code, code_verifier: verifier, client_id: c.client_id })).rejects.toThrow();
  });

  it('link mágico e fila de e-mail: uso único, e-mail único sem caixa e claim sem duplicar', async () => {
    await db.pool.query('TRUNCATE users, email_outbox CASCADE');
    const users = new DrizzleUserRepository(db.db);
    const svc = new UserService(users, new DrizzleAuditLog(db.db));
    const root = { id: 'superadmin', name: 'root', role: Role.SuperAdmin };
    const u = await svc.create(root, { email: 'mail.pg@example.test', name: 'Mail', password: 'senha-forte-123', role: Role.Admin });
    const links = new DrizzleMagicLinkStore(db.db);
    const until = new Date(+now + 60_000);
    await links.create('h'.repeat(64), u.id, until, now);
    expect(await links.consume('h'.repeat(64), now)).toEqual({ userId: u.id, createdAt: now });
    expect(await links.consume('h'.repeat(64), now)).toBeNull();

    const pending = { userId: u.id, oldEmail: u.email, email: 'mail@exemplo.com', hash: 'a'.repeat(64), createdAt: now, expiresAt: until };
    await links.create('o'.repeat(64), u.id, until, now);
    expect(await users.requestEmailChange(pending, now)).toBe(true);
    expect(await users.confirmEmailChange(u.id, pending.hash, until)).toBeNull();
    expect((await users.findByEmail(u.email))?.id).toBe(u.id);
    const confirmedAt = new Date(+now + 1);
    const confirmations = await Promise.all([users.confirmEmailChange(u.id, pending.hash, confirmedAt), users.confirmEmailChange(u.id, pending.hash, confirmedAt)]);
    expect(confirmations.filter(Boolean)).toEqual([pending]);
    expect((await users.findByEmail('MAIL@exemplo.com'))?.id).toBe(u.id);
    expect(await users.findByEmail(u.email)).toBeNull();
    expect(await links.consume('o'.repeat(64), confirmedAt)).toBeNull();
    expect(await users.markLogin(u.id, confirmedAt, { issuedAt: now })).toBe(false);
    expect(await users.markLogin(u.id, confirmedAt, { email: pending.email })).toBe(true);
    await links.create('e'.repeat(64), u.id, new Date(now.getTime() - 1), now);
    expect(await links.consume('e'.repeat(64), now)).toBeNull();

    const box = new DrizzleOutboxStore(db.db);
    const msg = { to: 'mail@exemplo.com', subject: 's', text: 't', html: '<p>t</p>' };
    await box.add({ id: crypto.randomUUID(), kind: 'magic_link', message: msg, attempts: 0, status: 'pending', nextAttemptAt: now, lastError: null, createdAt: now, sentAt: null });
    const [a, b] = await Promise.all([box.claim(10, now), box.claim(10, now)]);
    expect(a.length + b.length).toBe(1);
    const item = (a[0] ?? b[0])!;
    expect(item.message).toEqual(msg);
    expect(await box.claim(10, now)).toHaveLength(0);
    await box.markRetry(item.id, 'falhou', now);
    expect(await box.claim(10, new Date(now.getTime() + 1))).toHaveLength(1);
    await box.markSent(item.id, now);
    expect(await box.claim(10, new Date(now.getTime() + 3_600_000))).toHaveLength(0);
  });
});

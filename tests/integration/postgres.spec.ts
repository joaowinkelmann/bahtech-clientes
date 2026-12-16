import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { Pool } from 'pg';
import { DrizzleAuditLog } from '../../src/Audit/Infrastructure/DrizzleAuditLog';
import { Customer } from '../../src/Customers/Domain/Customer';
import type { CustomerRepository } from '../../src/Customers/Domain/CustomerRepository';
import { DrizzleCustomerRepository } from '../../src/Customers/Infrastructure/DrizzleCustomerRepository';
import { InMemoryCustomerRepository } from '../../src/Customers/Infrastructure/InMemoryCustomerRepository';
import { Role } from '../../src/Identity/Domain/Role';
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
});

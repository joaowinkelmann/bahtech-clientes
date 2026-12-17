import { beforeEach, describe, expect, it } from 'bun:test';
import { planAllows, Plan } from '../../../src/Billing/Domain/Plan';
import { FlagService } from '../../../src/Flags/Application/FlagService';
import { InMemoryFlagStore } from '../../../src/Flags/Infrastructure/InMemoryFlagStore';
import { InMemoryAuditLog } from '../../../src/Audit/Infrastructure/InMemoryAuditLog';
import { UserService } from '../../../src/Identity/Application/UserService';
import { InMemoryUserRepository } from '../../../src/Identity/Infrastructure/InMemoryUserRepository';
import { Role, type Actor } from '../../../src/Identity/Domain/Role';
import { ForbiddenError } from '../../../src/Shared/Domain/DomainError';

const root: Actor = { id: 'superadmin', name: 'root', role: Role.SuperAdmin, plan: Plan.Enterprise };
const as = (plan: Plan, id = `u-${plan}`): Actor => ({ id, name: id, role: Role.Admin, plan });

describe('Plan', () => {
  it('hierarquia Free < Pro < Enterprise', () => {
    expect(planAllows(Plan.Free, Plan.Pro)).toBe(false);
    expect(planAllows(Plan.Pro, Plan.Pro)).toBe(true);
    expect(planAllows(Plan.Enterprise, Plan.Pro)).toBe(true);
    expect(planAllows(Plan.Pro, undefined)).toBe(true);
  });
});

describe('Flags por plano', () => {
  let flags: FlagService;
  beforeEach(() => {
    flags = new FlagService(new InMemoryFlagStore(), new InMemoryAuditLog());
  });

  it('dark mode e CSV só a partir do Pro; MCP só no Enterprise', async () => {
    const free = await flags.evaluate(as(Plan.Free));
    const pro = await flags.evaluate(as(Plan.Pro));
    const ent = await flags.evaluate(as(Plan.Enterprise));
    expect([free['ui.dark_mode'], pro['ui.dark_mode']]).toEqual([false, true]);
    expect([free['customers.export_csv'], pro['customers.export_csv']]).toEqual([false, true]);
    expect([pro['mcp.access'], ent['mcp.access']]).toEqual([false, true]);
    expect(free['customers.history']).toBe(true);
  });

  it('override global não fura o plano (ligar para todos não dá Pro ao Free)', async () => {
    await flags.set(root, 'ui.dark_mode', null, true);
    expect(await flags.isEnabled(as(Plan.Free), 'ui.dark_mode')).toBe(false);
  });

  it('override por usuário vale como cortesia/trial mesmo abaixo do plano', async () => {
    await flags.set(root, 'ui.dark_mode', 'u-trial', true);
    expect(await flags.isEnabled(as(Plan.Free, 'u-trial'), 'ui.dark_mode')).toBe(true);
  });

  it('override global pode desligar para quem tem o plano (kill switch)', async () => {
    await flags.set(root, 'ui.dark_mode', null, false);
    expect(await flags.isEnabled(as(Plan.Enterprise), 'ui.dark_mode')).toBe(false);
  });

  it('a lista informa o plano mínimo de cada flag', async () => {
    const l = await flags.list(root);
    expect(l.find((f) => f.key === 'ui.dark_mode')?.minPlan).toBe('PRO');
    expect(l.find((f) => f.key === 'customers.history')?.minPlan).toBeNull();
  });
});

describe('Plano da conta', () => {
  let users: UserService;
  let audit: InMemoryAuditLog;
  beforeEach(() => {
    audit = new InMemoryAuditLog();
    users = new UserService(new InMemoryUserRepository(), audit);
  });

  it('superadmin cria conta com plano; usuários criados pela conta herdam o plano dela', async () => {
    const acme = await users.create(root, { email: 'acme@example.test', name: 'Acme', password: 'senha-forte-123', role: Role.Admin, plan: Plan.Pro });
    expect(acme.plan).toBe(Plan.Pro);
    const mod = await users.create({ id: acme.id, name: 'Acme', role: Role.Admin, plan: Plan.Pro }, {
      email: 'acme.mod@example.test', name: 'Mod', password: 'senha-forte-123', role: Role.Moderator, plan: Plan.Enterprise,
    });
    expect(mod.plan).toBe(Plan.Pro);
  });

  it('só superadmin troca plano, e a troca é auditada', async () => {
    const u = await users.create(root, { email: 'beta@example.test', name: 'Beta', password: 'senha-forte-123', role: Role.Admin });
    expect(u.plan).toBe(Plan.Free);
    await expect(users.setPlan(as(Plan.Pro, 'x'), u.id, Plan.Enterprise)).rejects.toBeInstanceOf(ForbiddenError);
    const up = await users.setPlan(root, u.id, Plan.Enterprise);
    expect(up.plan).toBe(Plan.Enterprise);
    const e = (await audit.list({ entityId: u.id })).at(-1)!;
    expect(e).toMatchObject({ action: 'user.plan_changed', before: { plan: 'FREE' }, after: { plan: 'ENTERPRISE' } });
  });
});

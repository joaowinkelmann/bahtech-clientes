import { beforeEach, describe, expect, it } from 'bun:test';
import { CustomerService } from '../../../src/Customers/Application/CustomerService';
import { InMemoryCustomerRepository } from '../../../src/Customers/Infrastructure/InMemoryCustomerRepository';
import { InMemoryAuditLog } from '../../../src/Audit/Infrastructure/InMemoryAuditLog';
import { Role, type Actor } from '../../../src/Identity/Domain/Role';
import { ConflictError, DomainError, ForbiddenError, NotFoundError } from '../../../src/Shared/Domain/DomainError';
import { validInput } from '../Customers/Customer.spec';

const actor = (role: Role): Actor => ({ id: `u-${role}`, name: role, role });
const admin = actor(Role.Admin);
const mod = actor(Role.Moderator);
const viewer = actor(Role.Viewer);
const root = actor(Role.SuperAdmin);

let repo: InMemoryCustomerRepository;
let audit: InMemoryAuditLog;
let svc: CustomerService;
let seq = 0;

beforeEach(() => {
  repo = new InMemoryCustomerRepository();
  audit = new InMemoryAuditLog();
  seq = 0;
  svc = new CustomerService(repo, audit, { now: () => new Date('2026-12-16T12:00:00Z'), id: () => `c${++seq}` });
});

describe('CustomerService', () => {
  it('isola clientes, CPF e histórico por ambiente e bloqueia escrita na avaliação expirada', async () => {
    const first = { ...admin, workspace: 'first' };
    const second = { ...admin, workspace: 'second' };
    const a = await svc.register(first, validInput);
    const b = await svc.register(second, validInput);
    expect((await svc.list(first, {})).items.map((item) => item.id)).toEqual([a.id]);
    expect((await svc.list(admin, {})).items).toEqual([]);
    await expect(svc.get(first, b.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.history(first, b.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.update({ ...first, readOnly: true }, a.id, validInput)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await svc.get({ ...first, readOnly: true }, a.id)).id).toBe(a.id);
  });

  it('moderador cadastra e a auditoria registra o depois', async () => {
    const view = await svc.register(mod, validInput, { via: 'web' });
    expect(view.id).toBe('c1');
    expect(view.status).toBe('PENDING');
    const [entry] = await audit.list({ entityId: 'c1' });
    expect(entry.action).toBe('customer.created');
    expect(entry.actor.role).toBe(Role.Moderator);
    expect(entry.before).toBeNull();
    expect(entry.after?.name).toBe('Maria da Silva');
    expect(entry.via).toBe('web');
  });

  it('leitor não cadastra', async () => {
    await expect(svc.register(viewer, validInput)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('CPF duplicado gera conflito', async () => {
    await svc.register(mod, validInput);
    await expect(svc.register(mod, { ...validInput, cpf: '52998224725' })).rejects.toBeInstanceOf(ConflictError);
  });

  it('edição registra antes e depois e o diff de campos', async () => {
    await svc.register(mod, validInput);
    await svc.update(mod, 'c1', { ...validInput, name: 'Maria Souza' });
    const entries = await audit.list({ entityId: 'c1' });
    const upd = entries.find((e) => e.action === 'customer.updated')!;
    expect(upd.before?.name).toBe('Maria da Silva');
    expect(upd.after?.name).toBe('Maria Souza');
    expect(upd.changes).toEqual(['name']);
  });

  it('editar para CPF de outro cliente gera conflito', async () => {
    await svc.register(mod, validInput);
    await svc.register(mod, { ...validInput, cpf: '111.444.777-35' });
    await expect(svc.update(mod, 'c2', validInput)).rejects.toBeInstanceOf(ConflictError);
  });

  it('cliente inexistente', async () => {
    await expect(svc.get(admin, 'nope')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('inativar exige admin', async () => {
    await svc.register(mod, validInput);
    await expect(svc.changeStatus(mod, 'c1', 'inactivate', 'Duplicado')).rejects.toBeInstanceOf(ForbiddenError);
    const v = await svc.changeStatus(admin, 'c1', 'inactivate', 'Duplicado');
    expect(v.status).toBe('INACTIVE');
  });

  it('transição inválida vira DomainError', async () => {
    await svc.register(mod, validInput);
    await expect(svc.changeStatus(mod, 'c1', 'suspend', 'Atraso')).rejects.toBeInstanceOf(DomainError);
  });

  it('lista com filtros por nome (sem acento, sem caixa), CPF parcial e status', async () => {
    await svc.register(mod, validInput);
    await svc.register(mod, { ...validInput, name: 'João Pereira', cpf: '111.444.777-35' });
    await svc.changeStatus(mod, 'c2', 'activate');
    expect((await svc.list(admin, { name: 'joao' })).items.map((c) => c.id)).toEqual(['c2']);
    expect((await svc.list(admin, { cpf: '529.982' })).items.map((c) => c.id)).toEqual(['c1']);
    expect((await svc.list(admin, { status: 'ACTIVE' })).items.map((c) => c.id)).toEqual(['c2']);
    expect((await svc.list(admin, {})).total).toBe(2);
  });

  it('por padrão não lista inativos, a menos que peça', async () => {
    await svc.register(mod, validInput);
    await svc.changeStatus(admin, 'c1', 'inactivate', 'Duplicado');
    expect((await svc.list(admin, {})).total).toBe(0);
    expect((await svc.list(admin, { includeInactive: true })).total).toBe(1);
  });

  it('leitor vê CPF mascarado; moderador vê completo', async () => {
    await svc.register(mod, validInput);
    expect((await svc.get(viewer, 'c1')).cpf).toBe('***.982.247-**');
    expect((await svc.get(mod, 'c1')).cpf).toBe('529.982.247-25');
  });

  it('a busca por CPF não funciona para quem não vê o CPF completo', async () => {
    await svc.register(mod, validInput);
    await expect(svc.list(viewer, { cpf: '52998224725' })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('histórico exige audit:read', async () => {
    await svc.register(mod, validInput);
    await expect(svc.history(mod, 'c1')).rejects.toBeInstanceOf(ForbiddenError);
    expect((await svc.history(admin, 'c1')).length).toBe(1);
  });

  it('superadmin anonimiza (LGPD) e a auditoria não guarda os dados pessoais', async () => {
    await svc.register(mod, validInput);
    await expect(svc.anonymize(admin, 'c1')).rejects.toBeInstanceOf(ForbiddenError);
    await svc.anonymize(root, 'c1');
    expect(await repo.findById('c1')).toBeNull();
    const all = await audit.list({ entityId: 'c1' });
    expect(all.every((e) => e.before === null && e.after === null)).toBe(true);
    expect(all.at(-1)!.action).toBe('customer.anonymized');
  });

  it('pagina resultados', async () => {
    const cpfs = ['52998224725', '11144477735', '39053344705', '15350946056', '12345678909'];
    for (const [i, cpf] of cpfs.entries()) await svc.register(mod, { ...validInput, name: `Cliente ${i}`, cpf });
    const p = await svc.list(admin, { page: 2, pageSize: 2 });
    expect(p.total).toBe(5);
    expect(p.items.length).toBe(2);
    expect(p.page).toBe(2);
  });
});

describe('eventos de auditoria de status', () => {
  it('usa nomes no particípio', async () => {
    await svc.register(mod, validInput);
    await svc.changeStatus(mod, 'c1', 'activate');
    await svc.changeStatus(mod, 'c1', 'suspend', 'Atraso no pagamento');
    await svc.changeStatus(admin, 'c1', 'inactivate', 'Encerrou contrato');
    const actions = (await audit.list({ entityId: 'c1' })).map((e) => e.action);
    expect(actions).toEqual([
      'customer.created',
      'customer.activated',
      'customer.suspended',
      'customer.inactivated',
    ]);
  });
});

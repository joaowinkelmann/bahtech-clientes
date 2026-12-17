import { diff, type AuditChannel, type AuditLog } from '../../Audit/Domain/AuditEntry';
import { can, Role, type Actor } from '../../Identity/Domain/Role';
import { authorize } from '../../Shared/Domain/Authorize';
import { ConflictError, ForbiddenError, NotFoundError } from '../../Shared/Domain/DomainError';
import { Customer, type CustomerInput, type CustomerProps } from '../Domain/Customer';
import type { CustomerFilter, CustomerRepository, Page } from '../Domain/CustomerRepository';
import { CustomerStatus, type StatusAction } from '../Domain/CustomerStatus';

export interface CustomerView {
  id: string;
  name: string;
  cpf: string;
  phone: string;
  email: string | null;
  address: {
    cep: string;
    city: string;
    state: string;
    street: string;
    district: string;
    number: string;
    complement: string | null;
  };
  fullAddress: string;
  status: CustomerStatus;
  statusReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Clock {
  now(): Date;
  id(): string;
}

export interface RequestMeta {
  via?: AuditChannel;
  ip?: string | null;
}

const ACTION_PERMISSION = {
  activate: 'customers:activate',
  suspend: 'customers:suspend',
  inactivate: 'customers:inactivate',
} as const;

const ACTION_EVENT = {
  activate: 'customer.activated',
  suspend: 'customer.suspended',
  inactivate: 'customer.inactivated',
} as const;

const auditable = (p: CustomerProps) => ({ ...p, createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString() });
const workspaceOf = (actor: Actor) => actor.role === Role.SuperAdmin ? undefined : actor.workspace ?? null;

export class CustomerService {
  constructor(
    private readonly repo: CustomerRepository,
    private readonly audit: AuditLog,
    private readonly clock: Clock = { now: () => new Date(), id: () => crypto.randomUUID() },
  ) {}

  toView(c: Customer, actor: Actor): CustomerView {
    const s = c.toSnapshot();
    return {
      id: s.id,
      name: s.name,
      cpf: can(actor.role, 'customers:read_pii') ? c.cpf.formatted : c.cpf.masked,
      phone: c.phone.formatted,
      email: can(actor.role, 'customers:read_pii') ? s.email : null,
      address: {
        cep: c.address.cep.formatted,
        city: s.city,
        state: s.state,
        street: s.street,
        district: s.district,
        number: s.number,
        complement: s.complement,
      },
      fullAddress: c.fullAddress,
      status: s.status,
      statusReason: s.statusReason,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    };
  }

  async list(actor: Actor, filter: CustomerFilter): Promise<Page<CustomerView>> {
    authorize(actor, 'customers:read');
    const cpf = filter.cpf?.replace(/\D/g, '') || undefined;
    if (cpf && !can(actor.role, 'customers:read_pii')) throw new ForbiddenError('Seu perfil não pode buscar por CPF');
    if (filter.sortBy === 'cpf') authorize(actor, 'customers:read_pii');
    const page = await this.repo.list({ ...filter, cpf }, workspaceOf(actor));
    return { ...page, items: page.items.map((c) => this.toView(c, actor)) };
  }

  async get(actor: Actor, id: string): Promise<CustomerView> {
    authorize(actor, 'customers:read');
    return this.toView(await this.load(actor, id), actor);
  }

  async register(actor: Actor, input: CustomerInput, meta: RequestMeta = {}): Promise<CustomerView> {
    authorize(actor, 'customers:create');
    const c = Customer.register(input, { id: this.clock.id(), now: this.clock.now(), workspace: actor.workspace });
    await this.ensureCpfFree(c);
    await this.repo.save(c);
    await this.log(actor, 'customer.created', c.id, null, c.toSnapshot(), null, meta);
    return this.toView(c, actor);
  }

  async update(actor: Actor, id: string, input: CustomerInput, meta: RequestMeta = {}): Promise<CustomerView> {
    authorize(actor, 'customers:update');
    const c = await this.load(actor, id);
    const before = c.toSnapshot();
    c.update(input, this.clock.now());
    if (c.cpf.value !== before.cpf) await this.ensureCpfFree(c);
    await this.repo.save(c);
    await this.log(actor, 'customer.updated', id, before, c.toSnapshot(), null, meta);
    return this.toView(c, actor);
  }

  async changeStatus(
    actor: Actor,
    id: string,
    action: StatusAction,
    reason: string | null = null,
    meta: RequestMeta = {},
  ): Promise<CustomerView> {
    authorize(actor, ACTION_PERMISSION[action]);
    const c = await this.load(actor, id);
    const before = c.toSnapshot();
    c.apply(action, reason, this.clock.now());
    await this.repo.save(c);
    await this.log(actor, ACTION_EVENT[action], id, before, c.toSnapshot(), reason, meta);
    return this.toView(c, actor);
  }

  /** LGPD: apaga o cliente e remove dados pessoais da trilha de auditoria. Só superadmin. */
  async anonymize(actor: Actor, id: string, meta: RequestMeta = {}): Promise<void> {
    authorize(actor, 'customers:anonymize');
    await this.load(actor, id);
    await this.repo.delete(id);
    await this.audit.redact('customer', id);
    await this.log(actor, 'customer.anonymized', id, null, null, 'Solicitação LGPD', meta);
  }

  async history(actor: Actor, id: string) {
    authorize(actor, 'audit:read');
    if (actor.role !== Role.SuperAdmin) await this.load(actor, id);
    return this.audit.list({ entityType: 'customer', entityId: id });
  }

  async stats(actor: Actor) {
    authorize(actor, 'customers:read');
    return this.repo.countByStatus(workspaceOf(actor));
  }

  private async load(actor: Actor, id: string) {
    const c = await this.repo.findById(id, workspaceOf(actor));
    if (!c) throw new NotFoundError('Cliente não encontrado');
    return c;
  }

  private async ensureCpfFree(customer: Customer) {
    const other = await this.repo.findByCpf(customer.cpf.value, customer.workspace);
    if (other && other.id !== customer.id) throw new ConflictError('Já existe um cliente com este CPF', 'cpf');
  }

  private async log(
    actor: Actor,
    action: string,
    entityId: string,
    before: CustomerProps | null,
    after: CustomerProps | null,
    reason: string | null,
    meta: RequestMeta,
  ) {
    const b = before && auditable(before);
    const a = after && auditable(after);
    await this.audit.record({
      at: this.clock.now(),
      actor: { id: actor.id, name: actor.name, role: actor.role },
      action,
      entityType: 'customer',
      entityId,
      before: b,
      after: a,
      changes: diff(b, a),
      reason,
      via: meta.via ?? 'api',
      ip: meta.ip ?? null,
    });
  }
}

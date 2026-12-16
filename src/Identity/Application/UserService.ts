import type { AuditLog } from '../../Audit/Domain/AuditEntry';
import { isPlan, Plan } from '../../Billing/Domain/Plan';
import { authorize } from '../../Shared/Domain/Authorize';
import { collect, ConflictError, DomainError, ForbiddenError, NotFoundError } from '../../Shared/Domain/DomainError';
import { canManageRole, Role, type Actor } from '../Domain/Role';
import { toUserView, validatePassword, validateUsername, type UserRepository, type UserView } from '../Domain/User';

export interface CreateUserInput {
  username: string;
  name: string;
  password: string;
  role: Role;
  /** Só o superadmin escolhe; os demais criam usuários no plano da própria conta. */
  plan?: Plan;
}

export class UserService {
  constructor(
    private readonly users: UserRepository,
    private readonly audit: AuditLog,
    private readonly opts: { reserved?: string[]; trialPolicy?: () => Promise<{ plan: Plan; endsAt: Date } | null> } = {},
  ) {}

  async list(actor: Actor): Promise<UserView[]> {
    authorize(actor, 'users:manage');
    return (await this.users.list()).map(toUserView).sort((a, b) => a.username.localeCompare(b.username));
  }

  async create(actor: Actor, input: CreateUserInput): Promise<UserView> {
    authorize(actor, 'users:manage');
    if (!Object.values(Role).includes(input.role) || !canManageRole(actor.role, input.role)) {
      throw new ForbiddenError('Você não pode criar usuários com este papel');
    }
    const v = collect({
      username: () => validateUsername(input.username),
      name: () => {
        const n = (input.name ?? '').trim();
        if (n.length < 2) throw new DomainError('Nome é obrigatório', 'name');
        return n.slice(0, 80);
      },
      password: () => validatePassword(input.password),
    });
    if (this.opts.reserved?.map((r) => r.toLowerCase()).includes(v.username)) {
      throw new DomainError('Este usuário é reservado', 'username');
    }
    if (await this.users.findByUsername(v.username)) throw new ConflictError('Usuário já existe', 'username');
    // Superadmin cria contas (com trial automático, se configurado); as demais criações herdam a assinatura da conta.
    const root = actor.role === Role.SuperAdmin;
    const creator = root ? null : await this.users.findById(actor.id);
    const trial = root && input.role === Role.Admin && this.opts.trialPolicy ? await this.opts.trialPolicy() : null;
    const record = {
      id: crypto.randomUUID(),
      username: v.username,
      name: v.name,
      role: input.role,
      plan: root ? (input.plan && isPlan(input.plan) ? input.plan : Plan.Free) : (creator?.plan ?? Plan.Free),
      trialPlan: root ? (trial?.plan ?? null) : (creator?.trialPlan ?? null),
      trialEndsAt: root ? (trial?.endsAt ?? null) : (creator?.trialEndsAt ?? null),
      createdBy: root ? null : (creator?.createdBy ?? actor.id),
      passwordHash: await Bun.password.hash(v.password),
      active: true,
      createdAt: new Date(),
      lastLoginAt: null,
    };
    await this.users.save(record);
    const view = toUserView(record);
    await this.log(actor, 'user.created', record.id, null, view);
    return view;
  }

  async setActive(actor: Actor, id: string, active: boolean): Promise<UserView> {
    authorize(actor, 'users:manage');
    const u = await this.users.findById(id);
    if (!u) throw new NotFoundError('Usuário não encontrado');
    if (!canManageRole(actor.role, u.role)) throw new ForbiddenError();
    const before = toUserView(u);
    await this.users.save({ ...u, active });
    const after = { ...before, active };
    await this.log(actor, active ? 'user.enabled' : 'user.disabled', id, before, after);
    return after;
  }

  async setPlan(actor: Actor, id: string, plan: Plan): Promise<UserView> {
    authorize(actor, 'plans:manage');
    if (!isPlan(plan)) throw new DomainError('Plano inválido', 'plan');
    const u = await this.users.findById(id);
    if (!u) throw new NotFoundError('Usuário não encontrado');
    await this.users.save({ ...u, plan });
    await this.audit.record({
      at: new Date(), actor, action: 'user.plan_changed', entityType: 'user', entityId: id,
      before: { plan: u.plan }, after: { plan }, changes: ['plan'], reason: null, via: 'web', ip: null,
    });
    return { ...toUserView(u), plan };
  }

  private async log(actor: Actor, action: string, id: string, before: UserView | null, after: UserView | null) {
    const ser = (v: UserView | null) => v && { ...v, createdAt: v.createdAt.toISOString(), lastLoginAt: v.lastLoginAt?.toISOString() ?? null, trialEndsAt: v.trialEndsAt?.toISOString() ?? null };
    await this.audit.record({
      at: new Date(),
      actor,
      action,
      entityType: 'user',
      entityId: id,
      before: ser(before),
      after: ser(after),
      changes: [],
      reason: null,
      via: 'web',
      ip: null,
    });
  }
}

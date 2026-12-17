import type { AuditLog } from '../../Audit/Domain/AuditEntry';
import { isChannel, type ReleaseChannel } from '../../Flags/Domain/FeatureFlag';
import { isPlan, Plan } from '../../Billing/Domain/Plan';
import { authorize } from '../../Shared/Domain/Authorize';
import { collect, ConflictError, DomainError, ForbiddenError, NotFoundError } from '../../Shared/Domain/DomainError';
import { canManageRole, Role, type Actor } from '../Domain/Role';
import { toUserView, validateEmail, validatePassword, validateUsername, type UserRepository, type UserView } from '../Domain/User';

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
    private readonly opts: { reserved?: string[]; trialPolicy?: () => Promise<{ plan: Plan; endsAt: Date } | null>; onEntitlementChange?: () => void } = {},
  ) {}

  async list(actor: Actor): Promise<UserView[]> {
    authorize(actor, 'users:manage');
    return (await this.users.list())
      .filter((user) => actor.role === Role.SuperAdmin || (actor.workspace
        ? user.id === actor.workspace || user.createdBy === actor.workspace
        : !user.selfService && user.createdBy === actor.id))
      .map(toUserView).sort((a, b) => a.username.localeCompare(b.username));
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
      releaseChannel: root ? ('default' as const) : (creator?.releaseChannel ?? 'default'),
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

  /** E-mail do próprio usuário (para o link mágico). null remove. O superadmin não tem e-mail: entra só pela senha do .env. */
  async setOwnEmail(actor: Actor, raw: string | null): Promise<string | null> {
    if (actor.role === Role.SuperAdmin) throw new ForbiddenError('O superadmin entra só com a senha do .env');
    const user = await this.users.findById(actor.id);
    if (!user) throw new NotFoundError('Usuário não encontrado');
    const email = raw === null || raw.trim() === '' ? null : validateEmail(raw);
    if (email) {
      const other = await this.users.findByEmail(email);
      if (other && other.id !== user.id) throw new ConflictError('E-mail já usado por outro usuário', 'email');
    }
    await this.users.save({ ...user, email });
    return email;
  }

  async emailOf(id: string): Promise<string | null> {
    return (await this.users.findById(id))?.email ?? null;
  }

  async setActive(actor: Actor, id: string, active: boolean): Promise<UserView> {
    authorize(actor, 'users:manage');
    const u = await this.users.findById(id);
    if (!u) throw new NotFoundError('Usuário não encontrado');
    if (actor.role !== Role.SuperAdmin && u.createdBy !== actor.id) throw new NotFoundError('Usuário não encontrado');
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
    this.opts.onEntitlementChange?.();
    return { ...toUserView(u), plan };
  }

  /**
   * Canal de release da conta inteira (o admin e os usuários que ele criou).
   * "stable" tira a conta de qualquer canary na hora: as flags são avaliadas a cada requisição.
   */
  async setChannel(actor: Actor, accountId: string, channel: ReleaseChannel): Promise<UserView> {
    authorize(actor, 'flags:manage');
    if (!isChannel(channel)) throw new DomainError('Canal inválido', 'channel');
    const all = await this.users.list();
    const account = all.find((u) => u.id === accountId);
    if (!account) throw new NotFoundError('Conta não encontrada');
    for (const u of [account, ...all.filter((x) => x.createdBy === accountId)]) await this.users.save({ ...u, releaseChannel: channel });
    await this.audit.record({
      at: new Date(), actor, action: 'user.channel_changed', entityType: 'user', entityId: accountId,
      before: { channel: account.releaseChannel }, after: { channel }, changes: ['releaseChannel'], reason: null, via: 'web', ip: null,
    });
    this.opts.onEntitlementChange?.();
    return { ...toUserView(account), releaseChannel: channel };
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

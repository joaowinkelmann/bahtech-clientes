import type { EmailOutbox } from '../../Messaging/Application/EmailOutbox';
import { emailChangeMessage } from '../../Messaging/Domain/Templates';
import { newMagicToken, sha256 } from '../Domain/MagicLink';
import { AuthError } from './AuthService';
import type { AuditLog } from '../../Audit/Domain/AuditEntry';
import { isChannel, type ReleaseChannel } from '../../Flags/Domain/FeatureFlag';
import { isPlan, Plan } from '../../Billing/Domain/Plan';
import { authorize } from '../../Shared/Domain/Authorize';
import { collect, ConflictError, DomainError, ForbiddenError, NotFoundError } from '../../Shared/Domain/DomainError';
import { canManageRole, Role, type Actor } from '../Domain/Role';
import { toUserView, validateEmail, validatePassword, type UserRepository, type UserView } from '../Domain/User';

export interface CreateUserInput {
  email: string;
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
    private readonly opts: { reserved?: string[]; trialPolicy?: () => Promise<{ plan: Plan; endsAt: Date } | null>; onEntitlementChange?: () => void; emailChange?: {
      outbox: Pick<EmailOutbox, 'queue'>; publicUrl: string; minutes: number; now?: () => Date;
    } } = {},
  ) {}

  async list(actor: Actor): Promise<UserView[]> {
    authorize(actor, 'users:manage');
    return (await this.users.list())
      .filter((user) => actor.role === Role.SuperAdmin || (actor.workspace
        ? user.id === actor.workspace || user.createdBy === actor.workspace
        : !user.selfService && user.createdBy === actor.id))
      .map(toUserView).sort((a, b) => a.email.localeCompare(b.email));
  }

  async create(actor: Actor, input: CreateUserInput): Promise<UserView> {
    authorize(actor, 'users:manage');
    if (!Object.values(Role).includes(input.role) || !canManageRole(actor.role, input.role)) {
      throw new ForbiddenError('Você não pode criar usuários com este papel');
    }
    const v = collect({
      email: () => validateEmail(input.email),
      name: () => {
        const n = (input.name ?? '').trim();
        if (n.length < 2) throw new DomainError('Nome é obrigatório', 'name');
        return n.slice(0, 80);
      },
      password: () => validatePassword(input.password),
    });
    if (this.opts.reserved?.map((r) => r.toLowerCase()).includes(v.email)) {
      throw new DomainError('Este e-mail é reservado', 'email');
    }
    if (await this.users.findByEmail(v.email)) throw new ConflictError('E-mail já usado por outro usuário', 'email');
    // Superadmin cria contas (com trial automático, se configurado); as demais criações herdam a assinatura da conta.
    const root = actor.role === Role.SuperAdmin;
    const creator = root ? null : await this.users.findById(actor.id);
    const trial = root && input.role === Role.Admin && this.opts.trialPolicy ? await this.opts.trialPolicy() : null;
    const record = {
      id: crypto.randomUUID(),
      email: v.email,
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

  async requestEmailChange(actor: Actor, raw: string, password: string): Promise<void> {
    const options = this.opts.emailChange;
    if (actor.role === Role.SuperAdmin || !options) throw new ForbiddenError('Alteração de e-mail indisponível');
    const user = await this.users.findById(actor.id);
    if (!user?.active) throw new NotFoundError('Usuário não encontrado');
    if (!(await Bun.password.verify(password, user.passwordHash))) throw new AuthError('Senha atual inválida');
    const email = validateEmail(raw);
    if (this.opts.reserved?.includes(email)) throw new DomainError('Este e-mail é reservado', 'email');
    if (await this.users.findByEmail(email)) throw new ConflictError('E-mail já cadastrado', 'email');
    const now = options.now?.() ?? new Date();
    const token = newMagicToken();
    const saved = await this.users.requestEmailChange({
      userId: user.id, oldEmail: user.email, email, hash: sha256(token), createdAt: now,
      expiresAt: new Date(+now + options.minutes * 60_000),
    }, new Date(+now - 60_000));
    if (!saved) throw new AuthError('Aguarde um minuto para enviar outro link', 429);
    await options.outbox.queue('email_change', emailChangeMessage({
      to: email, link: `${options.publicUrl}/#email-change=${token}`, minutes: options.minutes,
    }));
  }

  async confirmEmailChange(actor: Actor, token: string): Promise<string> {
    if (actor.role === Role.SuperAdmin) throw new ForbiddenError('Alteração de e-mail indisponível');
    if (!/^[\w-]{43}$/.test(token)) throw new DomainError('Link inválido ou expirado', 'token');
    const now = this.opts.emailChange?.now?.() ?? new Date();
    const change = await this.users.confirmEmailChange(actor.id, sha256(token), now);
    if (!change) throw new DomainError('Link inválido, expirado ou e-mail indisponível', 'token');
    await this.audit.record({
      at: now, actor, action: 'user.email_changed', entityType: 'user', entityId: actor.id,
      before: null, after: null, changes: ['email'], reason: null, via: 'web', ip: null,
    });
    return change.email;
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
    await this.users.update(u.id, { active });
    const after = { ...before, active };
    await this.log(actor, active ? 'user.enabled' : 'user.disabled', id, before, after);
    return after;
  }

  async setPlan(actor: Actor, id: string, plan: Plan): Promise<UserView> {
    authorize(actor, 'plans:manage');
    if (!isPlan(plan)) throw new DomainError('Plano inválido', 'plan');
    const u = await this.users.findById(id);
    if (!u) throw new NotFoundError('Usuário não encontrado');
    await this.users.update(u.id, { plan });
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
    for (const u of [account, ...all.filter((x) => x.createdBy === accountId)]) await this.users.update(u.id, { releaseChannel: channel });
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

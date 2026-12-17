import type { AuditLog } from '../../Audit/Domain/AuditEntry';
import { DomainError } from '../../Shared/Domain/DomainError';
import { effectivePlan, Plan } from '../../Billing/Domain/Plan';
import { Role, type Actor } from '../Domain/Role';
import { normalizeUsername, validatePassword, type UserRecord, type UserRepository } from '../Domain/User';

export class AuthError extends Error {
  constructor(message = 'Usuário ou senha inválidos', readonly status = 401) {
    super(message);
    this.name = 'AuthError';
  }
}

export interface AuthOptions {
  superAdmin: { username: string; password: string };
  maxAttempts?: number;
  lockMinutes?: number;
  now?: () => Date;
}

export const SUPERADMIN_ID = 'superadmin';

/**
 * Login. O superadmin vive só no .env (SUPERADMIN_USERNAME / SUPERADMIN_PASSWORD):
 * não existe no banco, não pode ser editado nem removido pela aplicação.
 */
export class AuthService {
  private attempts = new Map<string, { count: number; lockedUntil: number }>();
  // Hash fictício para gastar o mesmo tempo quando o usuário não existe (evita enumeração por timing).
  private constructor(
    private readonly users: UserRepository,
    private readonly audit: AuditLog,
    private readonly superUsername: string,
    private readonly superHash: string,
    private readonly dummyHash: string,
    private readonly opts: Required<Omit<AuthOptions, 'superAdmin'>>,
  ) {}

  static async create(users: UserRepository, audit: AuditLog, opts: AuthOptions): Promise<AuthService> {
    try {
      validatePassword(opts.superAdmin.password, 'SUPERADMIN_PASSWORD', 16);
    } catch (e) {
      throw new DomainError(`SUPERADMIN_PASSWORD fraca: ${(e as Error).message}`, 'SUPERADMIN_PASSWORD');
    }
    const username = normalizeUsername(opts.superAdmin.username);
    if (!username) throw new DomainError('SUPERADMIN_USERNAME ausente', 'SUPERADMIN_USERNAME');
    const [superHash, dummyHash] = await Promise.all([
      Bun.password.hash(opts.superAdmin.password),
      Bun.password.hash(crypto.randomUUID()),
    ]);
    return new AuthService(users, audit, username, superHash, dummyHash, {
      maxAttempts: opts.maxAttempts ?? 5,
      lockMinutes: opts.lockMinutes ?? 15,
      now: opts.now ?? (() => new Date()),
    });
  }

  get superAdminUsername() {
    return this.superUsername;
  }

  async login(rawUsername: string, password: string, ip: string | null = null, portal?: 'workspace' | 'platform'): Promise<Actor> {
    const username = normalizeUsername(rawUsername);
    const key = `${portal ?? 'internal'}:${username}`;
    const now = this.opts.now().getTime();
    const state = this.attempts.get(key);
    if (state && state.lockedUntil > now) {
      throw new AuthError('Acesso bloqueado temporariamente por excesso de tentativas', 429);
    }

    let actor: Actor | null = null;
    if (username === this.superUsername) {
      if (await Bun.password.verify(password ?? '', this.superHash) && portal !== 'workspace') actor = { id: SUPERADMIN_ID, name: username, role: Role.SuperAdmin, plan: Plan.Enterprise };
    } else {
      const u = await this.users.findByUsername(username);
      const ok = await Bun.password.verify(password ?? '', u?.passwordHash ?? this.dummyHash);
      if (u && ok && u.active && portal !== 'platform') {
        actor = await this.toActor(u, new Date(now));
        await this.users.save({ ...u, lastLoginAt: new Date(now) });
      }
    }

    if (!actor) {
      const count = (state && state.lockedUntil <= now && state.lockedUntil > 0 ? 0 : state?.count ?? 0) + 1;
      const locked = count >= this.opts.maxAttempts;
      this.attempts.set(key, { count: locked ? 0 : count, lockedUntil: locked ? now + this.opts.lockMinutes * 60_000 : 0 });
      await this.audit.record({
        at: new Date(now),
        actor: { id: 'anonymous', name: username || '(vazio)', role: Role.Viewer },
        action: locked ? 'auth.locked' : 'auth.failed',
        entityType: 'auth',
        entityId: username || '-',
        before: null,
        after: null,
        changes: [],
        reason: null,
        via: 'web',
        ip,
      });
      throw new AuthError();
    }

    this.attempts.delete(key);
    await this.audit.record({
      at: new Date(now),
      actor,
      action: 'auth.login',
      entityType: 'auth',
      entityId: actor.id,
      before: null,
      after: null,
      changes: [],
      reason: null,
      via: 'web',
      ip,
    });
    return actor;
  }

  /** Revalida um actor vindo do JWT: usuário pode ter sido desativado ou rebaixado depois do login. */
  async resolve(id: string): Promise<Actor | null> {
    if (id === SUPERADMIN_ID) return { id, name: this.superUsername, role: Role.SuperAdmin, plan: Plan.Enterprise };
    const u = await this.users.findById(id);
    return u && u.active ? this.toActor(u, this.opts.now()) : null;
  }

  private async toActor(user: UserRecord, now: Date): Promise<Actor | null> {
    const owner = user.createdBy ? await this.users.findById(user.createdBy) : user;
    if (owner?.selfService && !owner.active) return null;
    const account = owner?.selfService ? owner : user;
    return {
      id: user.id, name: user.name, role: user.role, account: user.createdBy ?? user.id,
      plan: effectivePlan(account, now), contractedPlan: account.plan, channel: account.releaseChannel,
      ...(owner?.selfService && {
        workspace: owner.id,
        readOnly: owner.plan === Plan.Free && (!owner.trialEndsAt || owner.trialEndsAt <= now),
      }),
    };
  }
}

import type { AuditLog } from '../../Audit/Domain/AuditEntry';
import type { PaidPlan } from '../../Billing/Domain/Billing';
import type { EmailOutbox } from '../../Messaging/Application/EmailOutbox';
import { trialInvitationEmail } from '../../Messaging/Domain/Templates';
import { DomainError, ForbiddenError } from '../../Shared/Domain/DomainError';
import { newMagicToken, sha256 } from '../Domain/MagicLink';
import { Role } from '../Domain/Role';
import type { TrialSignupStore } from '../Domain/TrialSignup';
import { toUserView, validateEmail, validatePassword, type UserRepository } from '../Domain/User';

interface SignupOptions {
  publicUrl: string;
  minutes: number;
  reservedEmail?: string;
  policy: () => Promise<{ plan: PaidPlan; days: number } | null>;
  now?: () => Date;
}

export class TrialSignupService {
  constructor(
    private readonly users: UserRepository,
    private readonly store: TrialSignupStore,
    private readonly outbox: Pick<EmailOutbox, 'queue'>,
    private readonly audit: AuditLog,
    private readonly options: SignupOptions,
  ) {}

  async available() { return Boolean(await this.options.policy()); }

  async request(rawEmail: string) {
    const email = validateEmail(rawEmail);
    if (!(await this.available())) throw new ForbiddenError('Avaliação indisponível');
    if (email === this.options.reservedEmail || await this.users.findByEmail(email)) return;
    const now = this.options.now?.() ?? new Date();
    const token = newMagicToken();
    const accepted = await this.store.invite({
      hash: sha256(token), email, createdAt: now, expiresAt: new Date(+now + this.options.minutes * 60_000),
    }, new Date(+now - 60_000));
    if (accepted) await this.outbox.queue('trial_signup', trialInvitationEmail({
      to: email, link: `${this.options.publicUrl}/#trial=${token}`, minutes: this.options.minutes,
    }));
  }

  async invitationEmail(token: string): Promise<string> {
    if (!/^[\w-]{43}$/.test(token)) throw new DomainError('Link inválido ou expirado', 'token');
    const email = await this.store.findEmail(sha256(token), this.options.now?.() ?? new Date());
    if (!email) throw new DomainError('Link inválido ou expirado', 'token');
    return email;
  }

  async complete(token: string, input: { name: string; password: string }) {
    if (!/^[\w-]{43}$/.test(token)) throw new DomainError('Link inválido ou expirado', 'token');
    const trial = await this.options.policy();
    if (!trial) throw new ForbiddenError('Avaliação indisponível');
    const name = input.name.trim();
    if (name.length < 2 || name.length > 80) throw new DomainError('Informe um nome de 2 a 80 caracteres', 'name');
    const passwordHash = await Bun.password.hash(validatePassword(input.password));
    const now = this.options.now?.() ?? new Date();
    const record = await this.store.complete(sha256(token), now, {
      id: crypto.randomUUID(), name, passwordHash, role: Role.Admin, active: true,
      plan: 'FREE', trialPlan: trial.plan, trialEndsAt: new Date(+now + trial.days * 86_400_000),
      selfService: true, createdBy: null, releaseChannel: 'default', createdAt: now, lastLoginAt: null,
    });
    if (!record) throw new DomainError('Link inválido ou cadastro indisponível', 'token');
    await this.audit.record({
      at: now, actor: { id: record.id, name, role: record.role }, action: 'trial.started', entityType: 'user', entityId: record.id,
      before: null, after: { trialPlan: record.trialPlan, trialEndsAt: record.trialEndsAt?.toISOString() }, changes: [], reason: null, via: 'web', ip: null,
    });
    return toUserView(record);
  }
}

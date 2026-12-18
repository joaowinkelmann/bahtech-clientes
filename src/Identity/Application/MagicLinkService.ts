import type { AuditLog } from '../../Audit/Domain/AuditEntry';
import type { EmailOutbox } from '../../Messaging/Application/EmailOutbox';
import { magicLinkEmail } from '../../Messaging/Domain/Templates';
import { newMagicToken, sha256, type MagicLinkStore } from '../Domain/MagicLink';
import { Role, type Actor } from '../Domain/Role';
import { isLegacyEmail, normalizeEmail, type UserRepository } from '../Domain/User';
import { AuthError } from './AuthService';

export interface MagicLinkOptions {
  publicUrl: string;
  minutes: number;
  /** Pedidos por e-mail numa janela de 15 min (o limite por IP fica na rota). */
  perEmail?: number;
  now?: () => Date;
}

/**
 * Login sem senha: o pedido sempre responde igual (não revela se o e-mail existe),
 * o token vai no fragmento da URL (#magic=…), que não chega a logs nem a Referer,
 * e só vira sessão num POST da própria tela, então antivírus que abrem links não o consomem.
 */
export class MagicLinkService {
  private recent = new Map<string, number[]>();

  constructor(
    private readonly users: UserRepository,
    private readonly links: MagicLinkStore,
    private readonly outbox: EmailOutbox,
    private readonly audit: AuditLog,
    private readonly resolveActor: (id: string) => Promise<Actor | null>,
    private readonly opts: MagicLinkOptions,
  ) {}

  private now() {
    return this.opts.now?.() ?? new Date();
  }

  async request(rawEmail: string, ip: string | null = null): Promise<void> {
    const email = normalizeEmail(rawEmail);
    if (!email || email.length > 254 || isLegacyEmail(email)) return;
    const now = this.now().getTime();
    const window = (this.recent.get(email) ?? []).filter((t) => t > now - 15 * 60_000);
    if (window.length >= (this.opts.perEmail ?? 3)) return;
    this.recent.set(email, [...window, now]);
    if (this.recent.size > 10_000) this.recent.clear();

    const user = await this.users.findByEmail(email);
    if (!user || !user.active) return;
    const token = newMagicToken();
    await this.links.create(sha256(token), user.id, new Date(now + this.opts.minutes * 60_000), new Date(now));
    await this.outbox.queue('magic_link', magicLinkEmail({ to: email, name: user.name, link: `${this.opts.publicUrl}/#magic=${token}`, minutes: this.opts.minutes }));
    await this.log({ id: user.id, name: user.name, role: user.role }, 'auth.magic_link_requested', ip);
  }

  async verify(token: string, ip: string | null = null): Promise<Actor> {
    if (!/^[\w-]{40,64}$/.test(token ?? '')) throw new AuthError('Link inválido ou expirado');
    const now = this.now();
    const link = await this.links.consume(sha256(token), now);
    if (!link || !(await this.users.markLogin(link.userId, now, { issuedAt: link.createdAt }))) {
      throw new AuthError('Link inválido ou expirado');
    }
    const actor = await this.resolveActor(link.userId);
    if (!actor || actor.role === Role.SuperAdmin) throw new AuthError('Link inválido ou expirado');
    await this.log(actor, 'auth.login', ip, 'magic-link');
    return actor;
  }

  private log(actor: Actor, action: string, ip: string | null, reason: string | null = null) {
    return this.audit.record({
      at: this.now(), actor, action, entityType: 'auth', entityId: actor.id,
      before: null, after: null, changes: [], reason, via: 'web', ip,
    });
  }
}

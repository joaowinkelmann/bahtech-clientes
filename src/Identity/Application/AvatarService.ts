import type { AuditLog } from '../../Audit/Domain/AuditEntry';
import { DomainError } from '../../Shared/Domain/DomainError';
import { MAX_AVATAR_BYTES, sniffImage, type Avatar, type AvatarStore } from '../Domain/Avatar';
import type { Actor } from '../Domain/Role';

export class AvatarService {
  constructor(
    private readonly store: AvatarStore,
    private readonly audit: AuditLog,
    private readonly now: () => number = Date.now,
  ) {}

  get(subject: string): Promise<Avatar | null> {
    return this.store.get(subject);
  }

  /** URL com a versão na query: o navegador guarda a imagem em cache e troca quando ela muda. */
  async urlOf(subject: string, basePath = ''): Promise<string | null> {
    const v = await this.store.version(subject);
    return v ? `${basePath}/api/avatars/${encodeURIComponent(subject)}?v=${v.getTime()}` : null;
  }

  async set(actor: Actor, bytes: Uint8Array): Promise<void> {
    if (!bytes.length) throw new DomainError('Envie uma imagem', 'avatar');
    if (bytes.length > MAX_AVATAR_BYTES) throw new DomainError('Imagem grande demais (máx. 200 KB)', 'avatar');
    const contentType = sniffImage(bytes);
    if (!contentType) throw new DomainError('Use PNG, JPEG ou WebP', 'avatar');
    await this.store.save({ subject: actor.id, contentType, bytes, updatedAt: new Date(this.now()) });
    await this.log(actor, 'profile.avatar_updated');
  }

  async remove(actor: Actor): Promise<void> {
    await this.store.remove(actor.id);
    await this.log(actor, 'profile.avatar_removed');
  }

  private log(actor: Actor, action: string) {
    return this.audit.record({
      at: new Date(this.now()), actor, action, entityType: 'user', entityId: actor.id,
      before: null, after: null, changes: [], reason: null, via: 'web', ip: null,
    });
  }
}

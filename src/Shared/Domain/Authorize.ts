import { can, type Actor, type Permission } from '../../Identity/Domain/Role';
import { ForbiddenError } from './DomainError';

export function authorize(actor: Actor, permission: Permission): void {
  if (!can(actor.role, permission)) throw new ForbiddenError();
}

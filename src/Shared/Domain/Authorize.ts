import { actorCan, type Actor, type Permission } from '../../Identity/Domain/Role';
import { ForbiddenError } from './DomainError';

export function authorize(actor: Actor, permission: Permission): void {
  if (!actorCan(actor, permission)) throw new ForbiddenError();
}

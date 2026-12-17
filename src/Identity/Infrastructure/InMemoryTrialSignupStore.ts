import type { TrialInvitation, TrialSignupStore } from '../Domain/TrialSignup';
import type { UserRecord } from '../Domain/User';
import type { InMemoryUserRepository } from './InMemoryUserRepository';

export class InMemoryTrialSignupStore implements TrialSignupStore {
  private readonly invitations = new Map<string, TrialInvitation>();
  constructor(private readonly users: InMemoryUserRepository) {}

  async invite(invitation: TrialInvitation, cooldownStart: Date) {
    for (const [hash, item] of this.invitations) {
      if (item.expiresAt <= invitation.createdAt) this.invitations.delete(hash);
      else if (item.email === invitation.email) {
        if (item.createdAt > cooldownStart) return false;
        this.invitations.delete(hash);
      }
    }
    this.invitations.set(invitation.hash, invitation);
    return true;
  }

  async findEmail(hash: string, now: Date) {
    const invitation = this.invitations.get(hash);
    return invitation && invitation.expiresAt > now ? invitation.email : null;
  }

  async complete(hash: string, now: Date, user: Omit<UserRecord, 'email'>) {
    const invitation = this.invitations.get(hash);
    if (!invitation || invitation.expiresAt <= now) return null;
    const record = { ...user, email: invitation.email };
    if (!this.users.createIfAvailable(record)) return null;
    this.invitations.delete(hash);
    return record;
  }
}

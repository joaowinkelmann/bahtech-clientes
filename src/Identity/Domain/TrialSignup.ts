import type { UserRecord } from './User';

export interface TrialInvitation {
  hash: string;
  email: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface TrialSignupStore {
  invite(invitation: TrialInvitation, cooldownStart: Date): Promise<boolean>;
  findEmail(hash: string, now: Date): Promise<string | null>;
  complete(hash: string, now: Date, user: Omit<UserRecord, 'email'>): Promise<UserRecord | null>;
}

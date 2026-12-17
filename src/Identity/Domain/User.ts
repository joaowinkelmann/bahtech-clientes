import { DomainError } from '../../Shared/Domain/DomainError';
import type { Plan } from '../../Billing/Domain/Plan';
import { Role } from './Role';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  role: Role;
  plan: Plan;
  trialPlan: Plan | null;
  trialEndsAt: Date | null;
  /** Conta (admin) que criou este usuário; null quando criado pelo superadmin. */
  createdBy: string | null;
  selfService?: boolean;
  /** Canal de release da conta (propagado aos usuários dela). */
  releaseChannel: import('../../Flags/Domain/FeatureFlag').ReleaseChannel;
  passwordHash: string;
  active: boolean;
  createdAt: Date;
  lastLoginAt: Date | null;
}

export type UserView = Omit<UserRecord, 'passwordHash'>;

export interface UserRepository {
  findById(id: string): Promise<UserRecord | null>;
  /** Busca sem diferenciar maiúsculas (o e-mail já vem normalizado). */
  findByEmail(email: string): Promise<UserRecord | null>;
  save(user: UserRecord): Promise<void>;
  list(): Promise<UserRecord[]>;
}

export const normalizeEmail = (e: string) => (e ?? '').trim().toLowerCase();

export const legacyEmailDomain = 'legacy.bahtech.invalid';
export const isLegacyEmail = (email: string) => email.endsWith('@' + legacyEmailDomain);

export function validateEmail(e: string, field = 'email'): string {
  const v = normalizeEmail(e);
  if (isLegacyEmail(v) || v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) throw new DomainError('E-mail inválido', field);
  return v;
}

export function validatePassword(p: string, field = 'password', min = 12): string {
  if ((p ?? '').length < min) throw new DomainError(`A senha deve ter pelo menos ${min} caracteres`, field);
  if (p.length > 256) throw new DomainError('Senha longa demais', field);
  return p;
}

export const toUserView = ({ passwordHash: _omit, ...rest }: UserRecord): UserView => rest;

export const Role = {
  SuperAdmin: 'SUPERADMIN',
  Admin: 'ADMIN',
  Moderator: 'MODERATOR',
  Viewer: 'VIEWER',
} as const;
export type Role = (typeof Role)[keyof typeof Role];

export type Permission =
  | 'customers:read'
  | 'customers:read_pii'
  | 'customers:create'
  | 'customers:update'
  | 'customers:activate'
  | 'customers:suspend'
  | 'customers:inactivate'
  | 'customers:anonymize'
  | 'audit:read'
  | 'users:manage'
  | 'system:read'
  | 'flags:manage'
  | 'plans:manage';

/** Quem age: usuário logado na web, token de API ou cliente MCP. */
export interface Actor {
  id: string;
  name: string;
  role: Role;
  /** Plano da conta (gating de features). Ausente = Free. */
  plan?: import('../../Billing/Domain/Plan').Plan;
  contractedPlan?: import('../../Billing/Domain/Plan').Plan;
  /** Conta à qual o usuário pertence (o admin que o criou, ou ele mesmo). Base do sorteio de rollout. */
  account?: string;
  workspace?: string;
  readOnly?: boolean;
  /** Canal de release da conta. Ausente = padrão. */
  channel?: import('../../Flags/Domain/FeatureFlag').ReleaseChannel;
}

const VIEWER: Permission[] = ['customers:read'];
const MODERATOR: Permission[] = [
  ...VIEWER,
  'customers:read_pii',
  'customers:create',
  'customers:update',
  'customers:activate',
  'customers:suspend',
];
const ADMIN: Permission[] = [...MODERATOR, 'customers:inactivate', 'audit:read', 'users:manage'];
const SUPERADMIN: Permission[] = [...ADMIN, 'customers:anonymize', 'system:read', 'flags:manage', 'plans:manage'];

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  [Role.Viewer]: new Set(VIEWER),
  [Role.Moderator]: new Set(MODERATOR),
  [Role.Admin]: new Set(ADMIN),
  [Role.SuperAdmin]: new Set(SUPERADMIN),
};

const RANK: Record<Role, number> = { [Role.Viewer]: 1, [Role.Moderator]: 2, [Role.Admin]: 3, [Role.SuperAdmin]: 4 };

export const ROLE_LABEL: Record<Role, string> = {
  [Role.SuperAdmin]: 'Superadmin',
  [Role.Admin]: 'Admin',
  [Role.Moderator]: 'Moderador',
  [Role.Viewer]: 'Leitor',
};

export const can = (role: Role, p: Permission) => ROLE_PERMISSIONS[role]?.has(p) ?? false;

/** Um papel só cria/edita usuários de papéis estritamente abaixo dele. */
export const canManageRole = (actor: Role, target: Role) => can(actor, 'users:manage') && RANK[actor] > RANK[target];

export const permissionsOf = (role: Role): Permission[] => [...ROLE_PERMISSIONS[role]];

export const actorCan = (actor: Actor, permission: Permission) =>
  can(actor.role, permission) && (!actor.readOnly || permission === 'customers:read' || permission === 'customers:read_pii' || permission === 'audit:read');

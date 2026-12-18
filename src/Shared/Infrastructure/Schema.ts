import { bigint, bigserial, boolean, customType, integer, jsonb, smallint, pgEnum, pgTable, text, timestamp, unique, uuid, varchar, type AnyPgColumn } from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (v) => Buffer.from(v),
  fromDriver: (v) => new Uint8Array(v),
});

export const customerStatus = pgEnum('customer_status', ['PENDING', 'ACTIVE', 'SUSPENDED', 'INACTIVE']);
export const userRole = pgEnum('user_role', ['ADMIN', 'MODERATOR', 'VIEWER']);
export const planEnum = pgEnum('plan', ['FREE', 'PRO', 'ENTERPRISE']);
export const releaseChannel = pgEnum('release_channel', ['stable', 'default', 'canary']);

export const customers = pgTable('customers', {
  workspace: uuid('workspace').references((): AnyPgColumn => users.id),
  id: uuid('id').primaryKey(),
  name: varchar('name', { length: 120 }).notNull(),
  cpf: varchar('cpf', { length: 11 }).notNull(),
  phone: varchar('phone', { length: 11 }).notNull(),
  email: varchar('email', { length: 254 }),
  cep: varchar('cep', { length: 8 }).notNull(),
  city: varchar('city', { length: 80 }).notNull(),
  state: varchar('state', { length: 2 }).notNull(),
  street: varchar('street', { length: 160 }).notNull(),
  district: varchar('district', { length: 80 }).notNull(),
  number: varchar('number', { length: 10 }).notNull(),
  complement: varchar('complement', { length: 80 }),
  status: customerStatus('status').notNull(),
  statusReason: varchar('status_reason', { length: 280 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
}, (table) => [unique('customers_workspace_cpf_unique').on(table.workspace, table.cpf).nullsNotDistinct()]);

export const users = pgTable('users', {
  selfService: boolean('self_service').notNull().default(false),
  id: uuid('id').primaryKey(),
  name: varchar('name', { length: 80 }).notNull(),
  email: varchar('email', { length: 254 }).notNull(),
  role: userRole('role').notNull(),
  plan: planEnum('plan').notNull().default('FREE'),
  trialPlan: planEnum('trial_plan'),
  trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
  createdBy: uuid('created_by'),
  releaseChannel: releaseChannel('release_channel').notNull().default('default'),
  passwordHash: text('password_hash').notNull(),
  active: boolean('active').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  emailChangedAt: timestamp('email_changed_at', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
});

export const auditLog = pgTable('audit_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  at: timestamp('at', { withTimezone: true }).notNull(),
  actorId: varchar('actor_id', { length: 64 }).notNull(),
  actorName: varchar('actor_name', { length: 80 }).notNull(),
  actorRole: varchar('actor_role', { length: 16 }).notNull(),
  action: varchar('action', { length: 48 }).notNull(),
  entityType: varchar('entity_type', { length: 24 }).notNull(),
  entityId: varchar('entity_id', { length: 64 }).notNull(),
  before: jsonb('before').$type<Record<string, unknown> | null>(),
  after: jsonb('after').$type<Record<string, unknown> | null>(),
  changes: text('changes').array().notNull(),
  reason: varchar('reason', { length: 280 }),
  via: varchar('via', { length: 8 }).notNull(),
  ip: text('ip'),
});

export const featureFlagOverrides = pgTable('feature_flag_overrides', {
  key: varchar('key', { length: 64 }).notNull(),
  userId: varchar('user_id', { length: 64 }),
  enabled: boolean('enabled').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const paymentStatus = pgEnum('payment_status', ['pending', 'approved', 'rejected', 'expired']);

export const billingSettings = pgTable('billing_settings', {
  id: smallint('id').primaryKey().default(1),
  settings: jsonb('settings').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const payments = pgTable('payments', {
  id: uuid('id').primaryKey(),
  accountId: uuid('account_id').notNull(),
  plan: planEnum('plan').notNull(),
  amountCents: integer('amount_cents').notNull(),
  method: varchar('method', { length: 8 }).notNull(),
  status: paymentStatus('status').notNull(),
  statusDetail: varchar('status_detail', { length: 64 }),
  provider: varchar('provider', { length: 24 }).notNull(),
  providerOrderId: varchar('provider_order_id', { length: 64 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
});

export const featureFlagRollouts = pgTable('feature_flag_rollouts', {
  key: varchar('key', { length: 64 }).primaryKey(),
  stage: varchar('stage', { length: 8 }).notNull(),
  percent: smallint('percent').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const mfaFactors = pgTable('mfa_factors', {
  subject: varchar('subject', { length: 64 }).primaryKey(),
  secretEnc: text('secret_enc').notNull(),
  enabled: boolean('enabled').notNull(),
  lastStep: bigint('last_step', { mode: 'number' }).notNull(),
  recoveryHashes: text('recovery_hashes').array().notNull(),
  enabledAt: timestamp('enabled_at', { withTimezone: true }),
});

export const userAvatars = pgTable('user_avatars', {
  subject: varchar('subject', { length: 64 }).primaryKey(),
  contentType: varchar('content_type', { length: 16 }).notNull(),
  bytes: bytea('bytes').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});

export const trialInvitations = pgTable('trial_invitations', {
  email: varchar('email', { length: 254 }).primaryKey(),
  hash: varchar('hash', { length: 64 }).notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

export const emailChanges = pgTable('email_changes', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  oldEmail: varchar('old_email', { length: 254 }).notNull(),
  email: varchar('email', { length: 254 }).notNull(),
  hash: varchar('hash', { length: 64 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const magicLinks = pgTable('magic_links', {
  hash: varchar('hash', { length: 64 }).primaryKey(),
  userId: uuid('user_id').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

export const emailOutbox = pgTable('email_outbox', {
  id: uuid('id').primaryKey(),
  kind: varchar('kind', { length: 32 }).notNull(),
  message: jsonb('message').notNull(),
  attempts: integer('attempts').notNull(),
  status: varchar('status', { length: 8 }).notNull(),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull(),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
});

export const oauthClients = pgTable('oauth_clients', {
  clientId: varchar('client_id', { length: 64 }).primaryKey(),
  name: varchar('name', { length: 80 }).notNull(),
  redirectUris: text('redirect_uris').array().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

export const oauthPending = pgTable('oauth_pending', {
  id: varchar('id', { length: 64 }).primaryKey(),
  clientId: varchar('client_id', { length: 64 }).notNull(),
  redirectUri: text('redirect_uri').notNull(),
  codeChallenge: varchar('code_challenge', { length: 128 }).notNull(),
  scopes: text('scopes').array().notNull(),
  state: varchar('state', { length: 500 }),
  resource: text('resource'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const oauthCodes = pgTable('oauth_codes', {
  hash: varchar('hash', { length: 64 }).primaryKey(),
  clientId: varchar('client_id', { length: 64 }).notNull(),
  userId: uuid('user_id').notNull(),
  redirectUri: text('redirect_uri').notNull(),
  codeChallenge: varchar('code_challenge', { length: 128 }).notNull(),
  scopes: text('scopes').array().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const accessKeys = pgTable('access_keys', {
  id: uuid('id').primaryKey(),
  userId: uuid('user_id').notNull(),
  kind: varchar('kind', { length: 8 }).notNull(),
  name: varchar('name', { length: 80 }).notNull(),
  clientId: varchar('client_id', { length: 64 }),
  clientName: varchar('client_name', { length: 80 }),
  scopes: text('scopes').array().notNull(),
  accessHash: varchar('access_hash', { length: 64 }).notNull(),
  refreshHash: varchar('refresh_hash', { length: 64 }),
  prefix: varchar('prefix', { length: 16 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  refreshExpiresAt: timestamp('refresh_expires_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
});

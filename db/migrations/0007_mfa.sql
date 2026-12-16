-- MFA (TOTP) opcional. "subject" é o id do usuário ou "superadmin" (que não existe na tabela users).
CREATE TABLE IF NOT EXISTS mfa_factors (
  subject varchar(64) PRIMARY KEY,
  secret_enc text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  last_step bigint NOT NULL DEFAULT 0,
  recovery_hashes text[] NOT NULL DEFAULT '{}',
  enabled_at timestamptz
);

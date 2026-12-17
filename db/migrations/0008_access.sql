-- Acesso de ferramentas de IA ao MCP: API keys pessoais e OAuth 2.1 (clientes registrados dinamicamente).
-- Tokens nunca são guardados em claro: só o SHA-256.
CREATE TABLE IF NOT EXISTS oauth_clients (
  client_id varchar(64) PRIMARY KEY,
  name varchar(80) NOT NULL,
  redirect_uris text[] NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_pending (
  id varchar(64) PRIMARY KEY,
  client_id varchar(64) NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  redirect_uri text NOT NULL,
  code_challenge varchar(128) NOT NULL,
  scopes text[] NOT NULL,
  state varchar(500),
  resource text,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_codes (
  hash char(64) PRIMARY KEY,
  client_id varchar(64) NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redirect_uri text NOT NULL,
  code_challenge varchar(128) NOT NULL,
  scopes text[] NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS access_keys (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind varchar(8) NOT NULL CHECK (kind IN ('pat', 'oauth')),
  name varchar(80) NOT NULL,
  client_id varchar(64),
  client_name varchar(80),
  scopes text[] NOT NULL,
  access_hash char(64) NOT NULL UNIQUE,
  refresh_hash char(64) UNIQUE,
  prefix varchar(16) NOT NULL,
  created_at timestamptz NOT NULL,
  last_used_at timestamptz,
  expires_at timestamptz,
  refresh_expires_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS access_keys_user_idx ON access_keys (user_id, created_at DESC);

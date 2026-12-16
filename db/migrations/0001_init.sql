-- Bahtech Clientes: criação das tabelas (PostgreSQL 15+)
-- Executado em ordem por `bun run db:migrate`; também pode ser aplicado manualmente com psql.

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- unaccent() não é IMMUTABLE; este wrapper permite usá-lo em índice.
CREATE OR REPLACE FUNCTION f_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent', $1) $$;

DO $$ BEGIN
  CREATE TYPE customer_status AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'INACTIVE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('ADMIN', 'MODERATOR', 'VIEWER'); -- SUPERADMIN vive só no .env
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS customers (
  id            uuid PRIMARY KEY,
  name          varchar(120) NOT NULL,
  cpf           char(11)     NOT NULL,
  phone         varchar(11)  NOT NULL,
  cep           char(8)      NOT NULL,
  city          varchar(80)  NOT NULL,
  state         char(2)      NOT NULL,
  street        varchar(160) NOT NULL,
  district      varchar(80)  NOT NULL,
  number        varchar(10)  NOT NULL,
  complement    varchar(80),
  status        customer_status NOT NULL DEFAULT 'PENDING',
  status_reason varchar(280),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_cpf_unique UNIQUE (cpf),
  CONSTRAINT customers_cpf_digits CHECK (cpf ~ '^[0-9]{11}$'),
  CONSTRAINT customers_cep_digits CHECK (cep ~ '^[0-9]{8}$'),
  CONSTRAINT customers_phone_digits CHECK (phone ~ '^[0-9]{10,11}$'),
  CONSTRAINT customers_reason_when_needed CHECK (status NOT IN ('SUSPENDED', 'INACTIVE') OR status_reason IS NOT NULL)
);

-- Busca por nome sem acento/caixa com ILIKE '%termo%' usando trigramas.
CREATE INDEX IF NOT EXISTS customers_name_trgm ON customers USING gin (lower(f_unaccent(name)) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS customers_cpf_trgm ON customers USING gin (cpf gin_trgm_ops);
CREATE INDEX IF NOT EXISTS customers_status_idx ON customers (status);

CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY,
  username      varchar(32) NOT NULL UNIQUE,
  name          varchar(80) NOT NULL,
  role          user_role   NOT NULL,
  password_hash text        NOT NULL,
  active        boolean     NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  actor_id    varchar(64) NOT NULL,
  actor_name  varchar(80) NOT NULL,
  actor_role  varchar(16) NOT NULL,
  action      varchar(48) NOT NULL,
  entity_type varchar(24) NOT NULL,
  entity_id   varchar(64) NOT NULL,
  before      jsonb,
  after       jsonb,
  changes     text[] NOT NULL DEFAULT '{}',
  reason      varchar(280),
  via         varchar(8)  NOT NULL,
  ip          inet
);
CREATE INDEX IF NOT EXISTS audit_entity_idx ON audit_log (entity_type, entity_id, at);
CREATE INDEX IF NOT EXISTS audit_actor_idx ON audit_log (actor_id, at);

-- Auditoria append-only: proíbe DELETE e qualquer UPDATE que não seja
-- a redação LGPD (zerar before/after mantendo quem fez o quê e quando).
CREATE OR REPLACE FUNCTION audit_log_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'audit_log é append-only';
  END IF;
  IF NEW.before IS NOT NULL OR NEW.after IS NOT NULL
     OR (NEW.id, NEW.at, NEW.actor_id, NEW.action, NEW.entity_type, NEW.entity_id)
        IS DISTINCT FROM (OLD.id, OLD.at, OLD.actor_id, OLD.action, OLD.entity_type, OLD.entity_id) THEN
    RAISE EXCEPTION 'audit_log só permite redação de dados pessoais';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS audit_log_guard ON audit_log;
CREATE TRIGGER audit_log_guard BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_guard();

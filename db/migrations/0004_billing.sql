-- Cobrança: trial por conta, configuração editável pelo superadmin e pagamentos (Mercado Pago).
ALTER TABLE users ADD COLUMN IF NOT EXISTS trial_plan plan;
ALTER TABLE users ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS users_created_by_idx ON users (created_by);

-- Linha única (id = 1): o banco garante que só existe uma configuração.
CREATE TABLE IF NOT EXISTS billing_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  settings jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  CREATE TYPE payment_status AS ENUM ('pending', 'approved', 'rejected', 'expired');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES users(id),
  plan plan NOT NULL CHECK (plan <> 'FREE'),
  amount_cents integer NOT NULL CHECK (amount_cents >= 100),
  method varchar(8) NOT NULL CHECK (method IN ('pix', 'card')),
  status payment_status NOT NULL,
  status_detail varchar(64),
  provider varchar(24) NOT NULL,
  provider_order_id varchar(64) NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  approved_at timestamptz,
  UNIQUE (provider, provider_order_id)
);
CREATE INDEX IF NOT EXISTS payments_account_idx ON payments (account_id, created_at DESC);

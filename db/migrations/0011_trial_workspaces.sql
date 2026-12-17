ALTER TABLE users ADD COLUMN IF NOT EXISTS self_service boolean NOT NULL DEFAULT false;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS email varchar(254);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS workspace uuid REFERENCES users(id);

-- A prévia local pode já ter aplicado as versões separadas desta migração.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'customers'::regclass AND conname = 'customers_cpf_unique'
  ) THEN
    ALTER TABLE customers DROP CONSTRAINT customers_cpf_unique;
    ALTER TABLE customers ADD CONSTRAINT customers_workspace_cpf_unique
      UNIQUE NULLS NOT DISTINCT (workspace, cpf);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS trial_invitations (
  email varchar(254) PRIMARY KEY,
  hash varchar(64) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS trial_invitations_expires ON trial_invitations (expires_at);

UPDATE email_outbox
SET status = 'failed', last_error = 'Envio de cobrança de clientes descontinuado'
WHERE kind = 'customer_charge' AND status = 'pending';

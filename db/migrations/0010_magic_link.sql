-- Login por link mágico e fila de e-mails (outbox).
ALTER TABLE users ADD COLUMN IF NOT EXISTS email varchar(254);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (lower(email)) WHERE email IS NOT NULL;

-- Só o hash SHA-256 do token; uso único (DELETE ... RETURNING) e validade curta.
CREATE TABLE IF NOT EXISTS magic_links (
  hash varchar(64) PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS magic_links_expires ON magic_links (expires_at);

CREATE TABLE IF NOT EXISTS email_outbox (
  id uuid PRIMARY KEY,
  kind varchar(32) NOT NULL,
  message jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  status varchar(8) NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
  next_attempt_at timestamptz NOT NULL,
  last_error text,
  created_at timestamptz NOT NULL,
  sent_at timestamptz
);
CREATE INDEX IF NOT EXISTS email_outbox_due ON email_outbox (next_attempt_at) WHERE status = 'pending';

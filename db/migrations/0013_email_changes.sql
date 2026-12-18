ALTER TABLE users ADD COLUMN email_changed_at timestamptz;

CREATE TABLE email_changes (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  old_email varchar(254) NOT NULL,
  email varchar(254) NOT NULL,
  hash varchar(64) NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);

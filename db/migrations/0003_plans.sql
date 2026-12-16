-- Planos comerciais por conta. Usuários criados por uma conta herdam o plano dela.
DO $$ BEGIN
  CREATE TYPE plan AS ENUM ('FREE', 'PRO', 'ENTERPRISE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS plan plan NOT NULL DEFAULT 'FREE';

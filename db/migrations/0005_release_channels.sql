-- Canais de release por conta e estágio/rollout por feature (canary -> GA).
DO $$ BEGIN
  CREATE TYPE release_channel AS ENUM ('stable', 'default', 'canary');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS release_channel release_channel NOT NULL DEFAULT 'default';

CREATE TABLE IF NOT EXISTS feature_flag_rollouts (
  key varchar(64) PRIMARY KEY,
  stage varchar(8) NOT NULL CHECK (stage IN ('ga', 'canary')),
  percent smallint NOT NULL CHECK (percent BETWEEN 0 AND 100),
  updated_at timestamptz NOT NULL DEFAULT now()
);

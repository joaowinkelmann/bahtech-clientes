-- Overrides de feature flags. O catálogo (chaves, descrição e padrão) vive no código.
-- user_id NULL = override global.
CREATE TABLE IF NOT EXISTS feature_flag_overrides (
  key        varchar(64) NOT NULL,
  user_id    varchar(64),
  enabled    boolean     NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS feature_flag_overrides_scope ON feature_flag_overrides (key, COALESCE(user_id, '*'));

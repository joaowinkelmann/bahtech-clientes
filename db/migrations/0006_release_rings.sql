-- Anéis de release: canary -> default (padrão) -> stable. "ga" passa a se chamar "stable".
ALTER TABLE feature_flag_rollouts DROP CONSTRAINT IF EXISTS feature_flag_rollouts_stage_check;
UPDATE feature_flag_rollouts SET stage = 'stable' WHERE stage = 'ga';
ALTER TABLE feature_flag_rollouts ALTER COLUMN stage TYPE varchar(8);
ALTER TABLE feature_flag_rollouts ADD CONSTRAINT feature_flag_rollouts_stage_check CHECK (stage IN ('canary', 'default', 'stable'));

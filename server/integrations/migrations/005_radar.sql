BEGIN;
CREATE TABLE IF NOT EXISTS clicko_radar_history (
  scope text NOT NULL, region text NOT NULL, trend_id text NOT NULL,
  observed_at timestamptz NOT NULL, score smallint NOT NULL,
  observed_value double precision, metric_kind text,
  PRIMARY KEY (scope, region, trend_id, observed_at)
);
ALTER TABLE clicko_radar_history ADD COLUMN IF NOT EXISTS observed_value double precision;
ALTER TABLE clicko_radar_history ADD COLUMN IF NOT EXISTS metric_kind text;
CREATE TABLE IF NOT EXISTS clicko_radar_saved (
  scope text NOT NULL, trend_id text NOT NULL, data jsonb NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (scope, trend_id)
);
INSERT INTO clicko_schema_migrations(version) VALUES ('005_radar') ON CONFLICT DO NOTHING;
COMMIT;

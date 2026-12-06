-- Existing PostgreSQL connection; no new database or provider is provisioned here.
-- The repository also applies this idempotent bootstrap, following the existing Radar pattern.
CREATE TABLE IF NOT EXISTS clicko_operations (
  workspace_id text PRIMARY KEY,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

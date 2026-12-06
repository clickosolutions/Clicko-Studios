-- Additive only. No user data replacement, deletion or governance-schema assumption.
CREATE TABLE IF NOT EXISTS clicko_rate_limits (
  key_hash text PRIMARY KEY,
  hits integer NOT NULL CHECK(hits>0),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS clicko_rate_limits_expiry_idx ON clicko_rate_limits(expires_at);
CREATE TABLE IF NOT EXISTS clicko_private_drafts (
  workspace_id text NOT NULL,
  user_id text NOT NULL,
  revision integer NOT NULL CHECK(revision>=0),
  data jsonb NOT NULL CHECK(octet_length(data::text)<=22000000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,user_id)
);
-- Governance IDs are opaque strings in a separate legacy repository. Do not create
-- bogus foreign keys to the stale design-only server/schema.sql UUID schema.

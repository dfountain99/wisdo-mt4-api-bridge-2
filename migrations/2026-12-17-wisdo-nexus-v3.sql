-- Observed account telemetry, one bounded sample per 5-minute bucket. No synthetic history.
CREATE TABLE IF NOT EXISTS wisdo_nexus_account_samples (
  owner_user_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  bucket_at TIMESTAMPTZ NOT NULL,
  observed_at TIMESTAMPTZ NOT NULL,
  balance DOUBLE PRECISION NOT NULL,
  equity DOUBLE PRECISION NOT NULL,
  floating_pl DOUBLE PRECISION,
  margin DOUBLE PRECISION,
  currency TEXT,
  PRIMARY KEY(owner_user_id,account_id,bucket_at)
);
CREATE INDEX IF NOT EXISTS wisdo_nexus_sample_time ON wisdo_nexus_account_samples(owner_user_id,account_id,observed_at DESC);
-- One pending gauge command per account. Never infer execution from queue acceptance.
CREATE TABLE IF NOT EXISTS wisdo_nexus_hold_closes (
  owner_user_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  trade_id TEXT NOT NULL,
  external_ticket TEXT NOT NULL,
  symbol TEXT NOT NULL,
  command_id TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'reserved',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_user_id,account_id,request_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS wisdo_nexus_one_pending_hold ON wisdo_nexus_hold_closes(owner_user_id,account_id) WHERE state IN ('reserved','queued','unknown');

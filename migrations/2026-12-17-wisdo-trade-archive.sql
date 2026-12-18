CREATE TABLE IF NOT EXISTS wisdo_mt4_closed_trade_archive (
  owner_user_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  external_ticket TEXT NOT NULL,
  closed_at TIMESTAMPTZ NOT NULL,
  record JSONB NOT NULL,
  provenance TEXT NOT NULL DEFAULT 'reporter',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_user_id, account_id, external_ticket)
);
CREATE INDEX IF NOT EXISTS wisdo_mt4_closed_archive_time
  ON wisdo_mt4_closed_trade_archive(owner_user_id, account_id, closed_at DESC, external_ticket DESC);
CREATE TABLE IF NOT EXISTS wisdo_nexus_account_samples (
  owner_user_id TEXT NOT NULL, account_id TEXT NOT NULL,
  bucket_at TIMESTAMPTZ NOT NULL, observed_at TIMESTAMPTZ NOT NULL,
  balance DOUBLE PRECISION NOT NULL, equity DOUBLE PRECISION NOT NULL,
  floating_pl DOUBLE PRECISION, margin DOUBLE PRECISION, currency TEXT,
  PRIMARY KEY(owner_user_id,account_id,bucket_at)
);
CREATE INDEX IF NOT EXISTS wisdo_nexus_sample_time
  ON wisdo_nexus_account_samples(owner_user_id,account_id,observed_at DESC);

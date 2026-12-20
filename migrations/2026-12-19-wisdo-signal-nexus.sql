CREATE TABLE IF NOT EXISTS wisdo_signal_nexus_entities (
  owner_user_id text NOT NULL, account_id text NOT NULL, kind text NOT NULL,
  entity_id text NOT NULL, status text NOT NULL, observed_at timestamptz NOT NULL,
  record jsonb NOT NULL, PRIMARY KEY(owner_user_id, account_id, kind, entity_id)
);
CREATE INDEX IF NOT EXISTS wisdo_signal_nexus_entities_status
  ON wisdo_signal_nexus_entities(owner_user_id,account_id,status,observed_at DESC);
CREATE TABLE IF NOT EXISTS wisdo_signal_nexus_samples (
  owner_user_id text NOT NULL, account_id text NOT NULL, kind text NOT NULL,
  entity_id text NOT NULL, bucket text NOT NULL, observed_at timestamptz NOT NULL,
  pnl double precision NOT NULL, PRIMARY KEY(owner_user_id,account_id,kind,entity_id,bucket)
);
CREATE INDEX IF NOT EXISTS wisdo_signal_nexus_samples_time
  ON wisdo_signal_nexus_samples(owner_user_id,account_id,kind,entity_id,observed_at DESC);
CREATE TABLE IF NOT EXISTS wisdo_signal_nexus_events (
  owner_user_id text NOT NULL, account_id text NOT NULL, event_id text NOT NULL,
  observed_at timestamptz NOT NULL, record jsonb NOT NULL,
  PRIMARY KEY(owner_user_id,account_id,event_id)
);
CREATE INDEX IF NOT EXISTS wisdo_signal_nexus_events_time
  ON wisdo_signal_nexus_events(owner_user_id,account_id,observed_at DESC);
CREATE TABLE IF NOT EXISTS wisdo_signal_nexus_preferences (
  owner_user_id text NOT NULL, account_id text NOT NULL, record jsonb NOT NULL,
  PRIMARY KEY(owner_user_id,account_id)
);

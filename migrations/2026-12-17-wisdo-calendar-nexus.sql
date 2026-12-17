-- Private integration connection state. Never store Google tokens in general ecosystem state.
CREATE TABLE IF NOT EXISTS wisdo_calendar_google_connections (
  owner_user_id text PRIMARY KEY,
  google_subject text NOT NULL,
  calendar_id text NOT NULL,
  encrypted_refresh_token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS wisdo_calendar_oauth_states (
  owner_user_id text PRIMARY KEY,
  state_hash text NOT NULL,
  encrypted_verifier text NOT NULL,
  expires_at timestamptz NOT NULL
);

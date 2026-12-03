CREATE TABLE IF NOT EXISTS tokens (
  provider TEXT PRIMARY KEY,
  access_token TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  athlete_id TEXT,
  client_id TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activities (
  dedupe_key TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_state (
  provider TEXT PRIMARY KEY,
  synced_at TEXT,
  last_error TEXT,
  needs_code INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS removals (
  dedupe_key TEXT PRIMARY KEY,
  removed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mfa (
  provider TEXT PRIMARY KEY,
  payload TEXT NOT NULL
);

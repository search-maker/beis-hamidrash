-- The public key permits encryption, never decryption. No private key is stored.
CREATE TABLE study_backup_config (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 public_key TEXT NOT NULL, fingerprint TEXT NOT NULL,
 updated_at TEXT NOT NULL, updated_by TEXT NOT NULL REFERENCES users(id)
);
CREATE TABLE study_backup_runs (
 run_id TEXT PRIMARY KEY,
 artifact_id TEXT NOT NULL,
 fingerprint TEXT NOT NULL,
 digest TEXT NOT NULL,
 bytes INTEGER NOT NULL,
 completed_at TEXT NOT NULL
);
CREATE INDEX study_backup_runs_recent ON study_backup_runs(completed_at DESC);

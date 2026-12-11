ALTER TABLE users ADD COLUMN email TEXT;
ALTER TABLE users ADD COLUMN email_verified_at TEXT;
CREATE UNIQUE INDEX unique_user_email ON users(email) WHERE email IS NOT NULL;
CREATE TRIGGER require_registration_email BEFORE INSERT ON users
WHEN NEW.email IS NULL OR trim(NEW.email)=''
BEGIN SELECT RAISE(ABORT,'email is required for new registrations'); END;
CREATE TABLE account_tokens (
 token_hash TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 purpose TEXT NOT NULL CHECK(purpose IN ('verify_email','reset_password')),
 email TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 UNIQUE(user_id,purpose)
);
CREATE INDEX account_tokens_expiry ON account_tokens(expires_at);
-- Old printed recovery codes no longer grant access.
UPDATE users SET recovery_hash='';

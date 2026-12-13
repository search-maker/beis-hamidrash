-- Correspondence is separate from public study data, search, comparison and activity.
CREATE TABLE private_messages (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 pair_lo TEXT NOT NULL REFERENCES users(id),
 pair_hi TEXT NOT NULL REFERENCES users(id),
 sender_id TEXT NOT NULL REFERENCES users(id),
 recipient_id TEXT NOT NULL REFERENCES users(id),
 body TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT,
 CHECK(pair_lo<pair_hi),
 CHECK((sender_id=pair_lo AND recipient_id=pair_hi) OR (sender_id=pair_hi AND recipient_id=pair_lo))
);
CREATE INDEX private_pair ON private_messages(pair_lo,pair_hi,id);
CREATE INDEX private_sender ON private_messages(sender_id,id);
CREATE INDEX private_recipient ON private_messages(recipient_id,read_at,id);
CREATE TABLE private_blocks (
 user_id TEXT NOT NULL REFERENCES users(id),
 blocked_id TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL,
 PRIMARY KEY(user_id,blocked_id), CHECK(user_id<>blocked_id)
);
-- One-time, operator-only recovery. This is NOT an HTTP endpoint. No password or token is kept in the marker.
CREATE TABLE owner_recovery_jobs (
 recovery_key TEXT PRIMARY KEY CHECK(recovery_key='owner-mail-recovery-20261213'),
 new_user_id TEXT NOT NULL, handle TEXT NOT NULL, display_name TEXT NOT NULL,
 email TEXT NOT NULL, password_hash TEXT NOT NULL, completed_at TEXT NOT NULL
);
CREATE TRIGGER operator_recover_owner AFTER INSERT ON owner_recovery_jobs
BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM users WHERE is_owner=0 AND (email=NEW.email OR handle=NEW.handle COLLATE NOCASE)) THEN RAISE(ABORT,'owner recovery conflict: email or handle belongs to a different account') END; -- transaction guard
 UPDATE users SET handle=NEW.handle,display_name=NEW.display_name,email=NEW.email,email_verified_at=NULL,password_hash=NEW.password_hash,recovery_hash='' WHERE is_owner=1; -- preserve the owner ID and all authored content
 INSERT INTO users(id,handle,display_name,password_hash,recovery_hash,role,status,is_owner,email,email_verified_at,created_at)
 SELECT NEW.new_user_id,NEW.handle,NEW.display_name,NEW.password_hash,'','admin','approved',1,NEW.email,NULL,NEW.completed_at WHERE NOT EXISTS(SELECT 1 FROM users WHERE is_owner=1); -- only create when no owner exists
 DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE is_owner=1); -- revoke every old session
 DELETE FROM account_tokens WHERE user_id IN (SELECT id FROM users WHERE is_owner=1); -- revoke every old reset link
 UPDATE owner_recovery_jobs SET new_user_id='',handle='',display_name='',email='',password_hash='' WHERE recovery_key=NEW.recovery_key;
END;

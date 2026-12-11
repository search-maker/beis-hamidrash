-- Upgrade the existing database in place. Existing accounts and discussions are retained.
ALTER TABLE users ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0 CHECK(is_owner IN (0,1));
UPDATE users SET is_owner=1 WHERE role='admin';
DROP INDEX one_owner;
CREATE UNIQUE INDEX one_founder ON users(is_owner) WHERE is_owner=1;
CREATE TRIGGER protect_founder BEFORE UPDATE OF role,status,is_owner ON users
WHEN OLD.is_owner=1 AND (NEW.role<>'admin' OR NEW.status<>'approved' OR NEW.is_owner<>1)
BEGIN SELECT RAISE(ABORT,'founder account is protected'); END;
-- Compatibility with an older Worker during deployment of the new version.
CREATE TRIGGER assign_initial_founder AFTER INSERT ON users
WHEN NEW.role='admin' AND NEW.is_owner=0 AND NOT EXISTS(SELECT 1 FROM users WHERE is_owner=1)
BEGIN UPDATE users SET is_owner=1 WHERE id=NEW.id; END;
CREATE TRIGGER reject_extra_admin_registration BEFORE INSERT ON users
WHEN NEW.role='admin' AND NEW.is_owner=0 AND EXISTS(SELECT 1 FROM users WHERE is_owner=1)
BEGIN SELECT RAISE(ABORT,'additional admins must be appointed by the owner'); END;

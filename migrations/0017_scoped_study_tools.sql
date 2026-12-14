-- Fine-grained watches and narrowly scoped study management.
CREATE TABLE study_item_watches (
 user_id TEXT NOT NULL REFERENCES users(id),
 kind TEXT NOT NULL CHECK(kind IN ('branch','resource','author')),
 target_id TEXT NOT NULL,
 since_id INTEGER NOT NULL,
 read_id INTEGER NOT NULL,
 PRIMARY KEY(user_id,kind,target_id)
);
CREATE INDEX study_item_watches_target ON study_item_watches(kind,target_id,user_id);
CREATE TABLE study_topic_managers (
 topic_id TEXT NOT NULL REFERENCES study_nodes(id),
 user_id TEXT NOT NULL REFERENCES users(id),
 assigned_by TEXT NOT NULL REFERENCES users(id),
 PRIMARY KEY(topic_id,user_id)
);
CREATE TABLE study_branch_locks (
 branch_id TEXT PRIMARY KEY REFERENCES study_nodes(id),
 locked_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL
);
ALTER TABLE study_reports ADD COLUMN assigned_to TEXT REFERENCES users(id);
CREATE INDEX study_reports_assignee ON study_reports(assigned_to,status);
CREATE TRIGGER study_lock_position_create BEFORE INSERT ON positions
 WHEN EXISTS(SELECT 1 FROM study_branch_locks WHERE branch_id=NEW.branch_id) AND NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND role='admin' AND status='approved')
 BEGIN SELECT RAISE(ABORT,'study branch locked'); END;
CREATE TRIGGER study_lock_position_edit BEFORE UPDATE OF thesis,evidence,rebuttal,sources,side,status ON positions
 WHEN EXISTS(SELECT 1 FROM study_branch_locks WHERE branch_id=NEW.branch_id) AND NOT EXISTS(SELECT 1 FROM users WHERE id=COALESCE(NEW.edited_by,NEW.user_id) AND role='admin' AND status='approved')
 BEGIN SELECT RAISE(ABORT,'study branch locked'); END;
CREATE TRIGGER study_lock_comment_create BEFORE INSERT ON comments
 WHEN EXISTS(SELECT 1 FROM study_branch_locks WHERE branch_id=NEW.branch_id) AND NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND role='admin' AND status='approved')
 BEGIN SELECT RAISE(ABORT,'study branch locked'); END;
CREATE TRIGGER study_lock_comment_edit BEFORE UPDATE OF text ON comments
 WHEN EXISTS(SELECT 1 FROM study_branch_locks WHERE branch_id=NEW.branch_id) AND NOT EXISTS(SELECT 1 FROM users WHERE id=COALESCE(NEW.edited_by,NEW.user_id) AND role='admin' AND status='approved')
 BEGIN SELECT RAISE(ABORT,'study branch locked'); END;
CREATE TRIGGER study_lock_proof_create BEFORE INSERT ON study_proof_posts
 WHEN EXISTS(SELECT 1 FROM study_branch_locks WHERE branch_id=NEW.branch_id) AND NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND role='admin' AND status='approved')
 BEGIN SELECT RAISE(ABORT,'study branch locked'); END;
CREATE TRIGGER study_lock_proof_edit BEFORE UPDATE OF body,kind ON study_proof_posts
 WHEN EXISTS(SELECT 1 FROM study_branch_locks WHERE branch_id=NEW.branch_id) AND NOT EXISTS(SELECT 1 FROM users WHERE id=COALESCE(NEW.edited_by,NEW.user_id) AND role='admin' AND status='approved')
 BEGIN SELECT RAISE(ABORT,'study branch locked'); END;
CREATE TRIGGER study_lock_resource_create BEFORE INSERT ON study_resources
 WHEN NEW.kind='evidence' AND EXISTS(SELECT 1 FROM json_each(NEW.payload,'$.branches') j JOIN study_branch_locks l ON l.branch_id=j.value) AND NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.created_by AND role='admin' AND status='approved')
 BEGIN SELECT RAISE(ABORT,'study branch locked'); END;
CREATE TRIGGER study_lock_resource_edit BEFORE UPDATE OF payload ON study_resources
 WHEN NEW.kind='evidence' AND OLD.payload IS NOT NEW.payload AND EXISTS(SELECT 1 FROM json_each(NEW.payload,'$.branches') j JOIN study_branch_locks l ON l.branch_id=j.value) AND NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.edited_by AND role='admin' AND status='approved')
 BEGIN SELECT RAISE(ABORT,'study branch locked'); END;

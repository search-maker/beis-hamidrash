-- Additive: no existing public content is rewritten.
CREATE TABLE study_branch_seen (
 user_id TEXT NOT NULL REFERENCES users(id),
 branch_id TEXT NOT NULL REFERENCES study_nodes(id),
 cursor INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(user_id,branch_id)
);
CREATE TABLE study_reports (
 id TEXT PRIMARY KEY,
 reporter_id TEXT NOT NULL REFERENCES users(id),
 node_id TEXT NOT NULL REFERENCES study_nodes(id),
 entity_type TEXT NOT NULL,
 entity_id TEXT NOT NULL,
 reason TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('open','closed')),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 reviewed_by TEXT REFERENCES users(id), review_note TEXT
);
CREATE UNIQUE INDEX study_report_one_open ON study_reports(reporter_id,entity_type,entity_id) WHERE status='open';
CREATE INDEX study_reports_queue ON study_reports(status,created_at);
CREATE INDEX study_events_node ON study_events(node_id,id);
CREATE INDEX study_comment_author ON comments(branch_id,user_id,created_at);

-- Existing display names are unchanged.
CREATE TRIGGER distinct_new_display_name BEFORE INSERT ON users
WHEN EXISTS(SELECT 1 FROM users WHERE lower(trim(display_name))=lower(trim(NEW.display_name)))
BEGIN SELECT RAISE(ABORT,'duplicate display name'); END;
CREATE TRIGGER study_side_labels_locked BEFORE UPDATE OF payload ON study_nodes
WHEN OLD.kind='branch' AND EXISTS(SELECT 1 FROM positions WHERE branch_id=OLD.id)
 AND (
 COALESCE(json_extract(OLD.payload,'$.sides.pro'),'צד א׳') IS NOT COALESCE(json_extract(NEW.payload,'$.sides.pro'),'צד א׳')
 OR COALESCE(json_extract(OLD.payload,'$.sides.con'),'צד ב׳') IS NOT COALESCE(json_extract(NEW.payload,'$.sides.con'),'צד ב׳')
 OR COALESCE(json_extract(OLD.payload,'$.sides.other'),'צד נוסף') IS NOT COALESCE(json_extract(NEW.payload,'$.sides.other'),'צד נוסף')
 )
BEGIN SELECT RAISE(ABORT,'side labels locked'); END;

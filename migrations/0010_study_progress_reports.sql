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

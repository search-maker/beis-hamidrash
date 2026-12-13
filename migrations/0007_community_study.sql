-- Add authorship without changing the original seeded material or IDs.
ALTER TABLE study_nodes ADD COLUMN created_by TEXT REFERENCES users(id);
ALTER TABLE study_resources ADD COLUMN created_by TEXT REFERENCES users(id);
CREATE INDEX study_nodes_creator ON study_nodes(created_by);
CREATE INDEX study_resources_creator ON study_resources(created_by);
CREATE TABLE study_proof_posts (
 id TEXT PRIMARY KEY, resource_id TEXT NOT NULL REFERENCES study_resources(id),
 branch_id TEXT NOT NULL REFERENCES study_nodes(id), user_id TEXT NOT NULL REFERENCES users(id),
 parent_id TEXT REFERENCES study_proof_posts(id), ancestry TEXT NOT NULL DEFAULT '/',
 depth INTEGER NOT NULL DEFAULT 0 CHECK(depth BETWEEN 0 AND 8),
 kind TEXT NOT NULL CHECK(kind IN ('support','objection','answer','question','clarification')),
 body TEXT NOT NULL, quotation TEXT NOT NULL DEFAULT '',
 target_user_id TEXT REFERENCES users(id), hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0,1)),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, edited_by TEXT REFERENCES users(id)
);
CREATE INDEX study_proof_resource ON study_proof_posts(resource_id,created_at,id);
CREATE INDEX study_proof_author ON study_proof_posts(user_id,branch_id);
CREATE TABLE study_votes (
 resource_id TEXT NOT NULL REFERENCES study_resources(id), user_id TEXT NOT NULL REFERENCES users(id),
 verdict TEXT NOT NULL CHECK(verdict IN ('agree','disagree','uncertain')),
 resource_updated_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(resource_id,user_id)
);
CREATE TABLE study_personal (
 user_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL CHECK(kind IN ('bookmark','resume','draft')),
 item_key TEXT NOT NULL, payload TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(user_id,kind,item_key)
);
CREATE INDEX study_personal_recent ON study_personal(user_id,kind,updated_at);
CREATE TABLE study_seen (user_id TEXT PRIMARY KEY REFERENCES users(id), cursor INTEGER NOT NULL DEFAULT 0);
CREATE TRIGGER study_proof_create AFTER INSERT ON study_proof_posts
BEGIN
 INSERT INTO study_events(node_id,topic_id,entity_type,entity_id,actor_id,author_id,target_user_id,action,after_json,created_at)
 SELECT NEW.branch_id,n.topic_id,'proof',NEW.id,NEW.user_id,NEW.user_id,NEW.target_user_id,'create',json_object('body',NEW.body,'kind',NEW.kind,'quotation',NEW.quotation,'hidden',NEW.hidden),NEW.created_at FROM study_nodes n WHERE n.id=NEW.branch_id;
END;
CREATE TRIGGER study_proof_edit AFTER UPDATE OF body,kind,quotation,hidden ON study_proof_posts
WHEN OLD.body IS NOT NEW.body OR OLD.kind IS NOT NEW.kind OR OLD.quotation IS NOT NEW.quotation OR OLD.hidden IS NOT NEW.hidden
BEGIN
 INSERT INTO study_events(node_id,topic_id,entity_type,entity_id,actor_id,author_id,target_user_id,action,before_json,after_json,created_at)
 SELECT NEW.branch_id,n.topic_id,'proof',NEW.id,COALESCE(NEW.edited_by,NEW.user_id),NEW.user_id,NEW.target_user_id,CASE WHEN OLD.hidden=0 AND NEW.hidden=1 THEN 'hide' WHEN OLD.hidden=1 AND NEW.hidden=0 THEN 'restore' ELSE 'edit' END,json_object('body',OLD.body,'kind',OLD.kind,'quotation',OLD.quotation,'hidden',OLD.hidden),json_object('body',NEW.body,'kind',NEW.kind,'quotation',NEW.quotation,'hidden',NEW.hidden),NEW.updated_at FROM study_nodes n WHERE n.id=NEW.branch_id;
END;
CREATE TRIGGER study_proof_follow AFTER INSERT ON study_proof_posts
BEGIN
 INSERT OR IGNORE INTO study_watches(user_id,topic_id,level,email,since_id,read_id,email_cursor)
 SELECT NEW.user_id,n.topic_id,3,0,COALESCE((SELECT MAX(id) FROM study_events),0),COALESCE((SELECT MAX(id) FROM study_events),0),COALESCE((SELECT MAX(id) FROM study_events),0) FROM study_nodes n WHERE n.id=NEW.branch_id;
END;
CREATE TRIGGER study_node_creator_follow AFTER INSERT ON study_nodes WHEN NEW.created_by IS NOT NULL
BEGIN
 INSERT OR IGNORE INTO study_watches(user_id,topic_id,level,email,since_id,read_id,email_cursor)
 VALUES(NEW.created_by,NEW.topic_id,3,0,COALESCE((SELECT MAX(id) FROM study_events),0),COALESCE((SELECT MAX(id) FROM study_events),0),COALESCE((SELECT MAX(id) FROM study_events),0));
END;
CREATE TRIGGER study_resource_creator_follow AFTER INSERT ON study_resources WHEN NEW.created_by IS NOT NULL
BEGIN
 INSERT OR IGNORE INTO study_watches(user_id,topic_id,level,email,since_id,read_id,email_cursor)
 VALUES(NEW.created_by,NEW.topic_id,3,0,COALESCE((SELECT MAX(id) FROM study_events),0),COALESCE((SELECT MAX(id) FROM study_events),0),COALESCE((SELECT MAX(id) FROM study_events),0));
END;

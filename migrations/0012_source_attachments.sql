-- Files are stored in bounded chunks in the existing D1 database.
CREATE TABLE study_attachments (
 id TEXT PRIMARY KEY,
 resource_id TEXT NOT NULL REFERENCES study_resources(id),
 uploader_id TEXT NOT NULL REFERENCES users(id),
 filename TEXT NOT NULL, mime TEXT NOT NULL CHECK(mime IN ('application/pdf','image/jpeg','image/png','image/webp')),
 bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 5242880),
 digest TEXT NOT NULL, chunks INTEGER NOT NULL CHECK(chunks BETWEEN 1 AND 20),
 hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0,1)),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 edited_by TEXT NOT NULL REFERENCES users(id),
 UNIQUE(resource_id,digest)
);
CREATE INDEX study_attachments_resource ON study_attachments(resource_id,created_at,id);
CREATE INDEX study_attachments_uploader ON study_attachments(uploader_id);
CREATE TABLE study_attachment_chunks (
 attachment_id TEXT NOT NULL REFERENCES study_attachments(id) ON DELETE CASCADE,
 ordinal INTEGER NOT NULL CHECK(ordinal BETWEEN 0 AND 19),
 data BLOB NOT NULL CHECK(length(data) BETWEEN 1 AND 262144),
 PRIMARY KEY(attachment_id,ordinal)
);
CREATE TRIGGER study_attachment_quota BEFORE INSERT ON study_attachments
WHEN (SELECT COALESCE(SUM(bytes),0) FROM study_attachments WHERE uploader_id=NEW.uploader_id)+NEW.bytes>26214400
 OR (SELECT COALESCE(SUM(bytes),0) FROM study_attachments)+NEW.bytes>104857600
BEGIN SELECT RAISE(ABORT,'attachment storage quota'); END;

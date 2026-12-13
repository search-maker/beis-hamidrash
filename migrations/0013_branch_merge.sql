-- Consolidation is transactional. Preserve the original node and all prior revisions.
CREATE TABLE study_branch_merges (
 source_id TEXT PRIMARY KEY REFERENCES study_nodes(id),
 target_id TEXT NOT NULL REFERENCES study_nodes(id),
 topic_id TEXT NOT NULL REFERENCES study_nodes(id),
 actor_id TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL,
 CHECK(source_id<>target_id)
);
CREATE INDEX study_merge_target ON study_branch_merges(target_id);
CREATE TRIGGER merged_branch_no_reopen BEFORE UPDATE OF archived ON study_nodes
WHEN NEW.archived=0 AND EXISTS(SELECT 1 FROM study_branch_merges WHERE source_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'merged branch cannot reopen'); END;
CREATE TRIGGER merged_branch_no_position BEFORE INSERT ON positions
WHEN EXISTS(SELECT 1 FROM study_branch_merges WHERE source_id=NEW.branch_id)
BEGIN SELECT RAISE(ABORT,'merged branch'); END;
CREATE TRIGGER merged_branch_no_comment BEFORE INSERT ON comments
WHEN EXISTS(SELECT 1 FROM study_branch_merges WHERE source_id=NEW.branch_id)
BEGIN SELECT RAISE(ABORT,'merged branch'); END;
CREATE TRIGGER merged_branch_no_proof BEFORE INSERT ON study_proof_posts
WHEN EXISTS(SELECT 1 FROM study_branch_merges WHERE source_id=NEW.branch_id)
BEGIN SELECT RAISE(ABORT,'merged branch'); END;
CREATE TRIGGER merged_branch_resource_insert BEFORE INSERT ON study_resources
WHEN NEW.kind='evidence' AND EXISTS(SELECT 1 FROM json_each(NEW.payload,'$.branches') j JOIN study_branch_merges m ON m.source_id=j.value)
BEGIN SELECT RAISE(ABORT,'merged branch reference'); END;
CREATE TRIGGER merged_branch_resource_update BEFORE UPDATE OF payload ON study_resources
WHEN NEW.kind='evidence' AND EXISTS(SELECT 1 FROM json_each(NEW.payload,'$.branches') j JOIN study_branch_merges m ON m.source_id=j.value)
BEGIN SELECT RAISE(ABORT,'merged branch reference'); END;
CREATE TRIGGER merged_branch_summary_insert BEFORE INSERT ON study_summaries
WHEN EXISTS(SELECT 1 FROM json_each(NEW.refs) j JOIN study_branch_merges m ON m.source_id=j.value)
BEGIN SELECT RAISE(ABORT,'merged branch reference'); END;
CREATE TRIGGER merged_branch_summary_update BEFORE UPDATE OF refs ON study_summaries
WHEN EXISTS(SELECT 1 FROM json_each(NEW.refs) j JOIN study_branch_merges m ON m.source_id=j.value)
BEGIN SELECT RAISE(ABORT,'merged branch reference'); END;

-- Keep historical comments intact. One new general note per author and branch.
CREATE TRIGGER single_general_comment BEFORE INSERT ON comments
WHEN NEW.target_id IS NULL AND NEW.reply_to IS NULL AND EXISTS(SELECT 1 FROM comments c WHERE c.branch_id=NEW.branch_id AND c.user_id=NEW.user_id AND c.target_id IS NULL AND c.reply_to IS NULL)
BEGIN SELECT RAISE(ABORT,'single general comment per branch'); END;

CREATE TABLE IF NOT EXISTS feedback_topics (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL, body TEXT NOT NULL,
 category TEXT NOT NULL CHECK(category IN ('ideas','bugs','help','other')),
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','planned','resolved','closed')),
 hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0,1)),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS feedback_replies (
 id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES feedback_topics(id), user_id TEXT NOT NULL REFERENCES users(id),
 body TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0,1)), created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_topics_recent ON feedback_topics(hidden,updated_at DESC,id);
CREATE INDEX IF NOT EXISTS feedback_replies_topic ON feedback_replies(topic_id,hidden,created_at,id);
CREATE TABLE IF NOT EXISTS feedback_votes (
 topic_id TEXT NOT NULL REFERENCES feedback_topics(id), user_id TEXT NOT NULL REFERENCES users(id),
 value INTEGER NOT NULL CHECK(value IN (-1,1)), PRIMARY KEY(topic_id,user_id)
);

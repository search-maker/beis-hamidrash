PRAGMA foreign_keys = ON;
CREATE TABLE users (
 id TEXT PRIMARY KEY,
 handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
 display_name TEXT NOT NULL,
 password_hash TEXT NOT NULL,
 recovery_hash TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('admin','member')),
 status TEXT NOT NULL CHECK(status IN ('pending','approved','blocked')),
 application_note TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,
 reviewed_at TEXT
);
CREATE UNIQUE INDEX one_owner ON users(role) WHERE role='admin';
CREATE TABLE sessions (
 token_hash TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE positions (
 id TEXT PRIMARY KEY,
 branch_id TEXT NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id),
 side TEXT NOT NULL,
 thesis TEXT NOT NULL,
 evidence TEXT NOT NULL DEFAULT '',
 rebuttal TEXT NOT NULL DEFAULT '',
 sources TEXT NOT NULL DEFAULT '[]',
 status TEXT NOT NULL CHECK(status IN ('open','partial','agreed','withdrawn')),
 hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0,1)),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(branch_id,user_id)
);
CREATE INDEX positions_branch ON positions(branch_id,created_at);
CREATE TABLE position_history (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 position_id TEXT NOT NULL REFERENCES positions(id),
 snapshot TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX history_position ON position_history(position_id,id);
CREATE TRIGGER preserve_position BEFORE UPDATE OF thesis,evidence,rebuttal,sources,side,status ON positions
BEGIN
 INSERT INTO position_history(position_id,snapshot,created_at)
 VALUES(OLD.id,json_object('date',OLD.updated_at,'thesis',OLD.thesis,'evidence',OLD.evidence,'rebuttal',OLD.rebuttal,'sources',json(OLD.sources),'side',OLD.side,'status',OLD.status),NEW.updated_at);
END;
CREATE TABLE comments (
 id TEXT PRIMARY KEY,
 branch_id TEXT NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id),
 target_id TEXT REFERENCES positions(id),
 text TEXT NOT NULL,
 hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0,1)),
 created_at TEXT NOT NULL
);
CREATE INDEX comments_branch ON comments(branch_id,created_at);
CREATE TABLE editorials (
 branch_id TEXT PRIMARY KEY,
 summary TEXT NOT NULL,
 agreements TEXT NOT NULL,
 questions TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('open','disputed','agreed')),
 updated_at TEXT NOT NULL
);
CREATE TABLE proposals (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 topic_id TEXT NOT NULL,
 branch_id TEXT,
 title TEXT NOT NULL,
 text TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed','closed')),
 created_at TEXT NOT NULL
);
CREATE TABLE audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 actor_id TEXT NOT NULL REFERENCES users(id),
 user_id TEXT REFERENCES users(id),
 action TEXT NOT NULL,
 old_status TEXT,
 new_status TEXT,
 created_at TEXT NOT NULL
);
CREATE TABLE rate_limits (
 key TEXT PRIMARY KEY,
 count INTEGER NOT NULL,
 expires_at INTEGER NOT NULL
);

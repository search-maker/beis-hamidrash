-- No books, metadata, or permission are supplied by this migration.
CREATE TABLE otzaria_releases (
  release_id TEXT PRIMARY KEY,
  permission_ref TEXT NOT NULL CHECK(length(trim(permission_ref))>0),
  netfree_verified TEXT NOT NULL CHECK(length(trim(netfree_verified))>0),
  active INTEGER NOT NULL DEFAULT 0 CHECK(active IN (0,1))
);
CREATE UNIQUE INDEX otzaria_one_active ON otzaria_releases(active) WHERE active=1;
CREATE TABLE otzaria_books (
  release_id TEXT NOT NULL REFERENCES otzaria_releases(release_id) ON DELETE CASCADE,
  book_id TEXT NOT NULL,
  redistribution_evidence TEXT NOT NULL CHECK(length(trim(redistribution_evidence))>0),
  license TEXT NOT NULL CHECK(length(trim(license))>0),
  attribution TEXT NOT NULL CHECK(length(trim(attribution))>0),
  PRIMARY KEY(release_id,book_id)
);
CREATE TABLE otzaria_passages (
  release_id TEXT NOT NULL,
  book_id TEXT NOT NULL,
  ref TEXT NOT NULL,
  title TEXT NOT NULL,
  version TEXT NOT NULL,
  paragraphs TEXT NOT NULL,
  PRIMARY KEY(release_id,ref),
  FOREIGN KEY(release_id,book_id) REFERENCES otzaria_books(release_id,book_id) ON DELETE CASCADE
);

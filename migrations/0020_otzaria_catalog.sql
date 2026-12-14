ALTER TABLE otzaria_books ADD COLUMN title TEXT NOT NULL DEFAULT '';
ALTER TABLE otzaria_books ADD COLUMN page_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE otzaria_releases ADD COLUMN expected_books INTEGER NOT NULL DEFAULT 0;
ALTER TABLE otzaria_releases ADD COLUMN expected_passages INTEGER NOT NULL DEFAULT 0;
CREATE INDEX otzaria_book_title ON otzaria_books(release_id,title);

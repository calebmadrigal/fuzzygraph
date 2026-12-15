CREATE TABLE IF NOT EXISTS short_links (
    id TEXT PRIMARY KEY,
    path TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS short_links_path ON short_links(path);

/** Applied in order, once each. Never edit a shipped entry; append a new one. */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE authors (
    key TEXT PRIMARY KEY, name TEXT NOT NULL, sort_name TEXT NOT NULL,
    followed INTEGER NOT NULL DEFAULT 0, bibliography_at TEXT
  ) STRICT;

  CREATE TABLE books (
    isbn13 TEXT PRIMARY KEY CHECK (length(isbn13) = 13),
    title TEXT NOT NULL, subtitle TEXT, publisher TEXT, published TEXT, pages INTEGER,
    format TEXT, cover_url TEXT, work_key TEXT, source TEXT NOT NULL, fetched_at TEXT NOT NULL
  ) STRICT;

  CREATE TABLE book_authors (
    isbn13 TEXT NOT NULL REFERENCES books(isbn13) ON DELETE CASCADE,
    author_key TEXT NOT NULL REFERENCES authors(key), position INTEGER NOT NULL,
    PRIMARY KEY (isbn13, author_key)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE works (
    key TEXT PRIMARY KEY, title TEXT NOT NULL, year INTEGER, cover_id INTEGER,
    editions INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE TABLE author_works (
    author_key TEXT NOT NULL REFERENCES authors(key) ON DELETE CASCADE,
    work_key TEXT NOT NULL REFERENCES works(key) ON DELETE CASCADE,
    PRIMARY KEY (author_key, work_key)
  ) STRICT, WITHOUT ROWID;

  -- Every price check is kept, so each book builds its own price history.
  CREATE TABLE price_snapshots (
    id INTEGER PRIMARY KEY, isbn13 TEXT NOT NULL REFERENCES books(isbn13) ON DELETE CASCADE,
    source TEXT NOT NULL, fetched_at TEXT NOT NULL,
    total INTEGER NOT NULL, excluded INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX price_snapshots_latest ON price_snapshots (isbn13, source, fetched_at DESC);
  CREATE TABLE price_points (
    snapshot_id INTEGER NOT NULL REFERENCES price_snapshots(id) ON DELETE CASCADE,
    condition TEXT NOT NULL, kind TEXT NOT NULL,
    low INTEGER NOT NULL, p25 INTEGER NOT NULL, median INTEGER NOT NULL, p75 INTEGER NOT NULL,
    high INTEGER NOT NULL, count INTEGER NOT NULL, url TEXT,
    PRIMARY KEY (snapshot_id, kind, condition)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE manual_prices (
    id INTEGER PRIMARY KEY, isbn13 TEXT NOT NULL REFERENCES books(isbn13) ON DELETE CASCADE,
    condition TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('ask','sold')),
    cents INTEGER NOT NULL CHECK (cents > 0), place TEXT NOT NULL, seen_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX manual_prices_book ON manual_prices (isbn13);

  -- Latest figure per book and condition, so inventory lists never touch the history tables.
  CREATE TABLE current_values (
    isbn13 TEXT NOT NULL REFERENCES books(isbn13) ON DELETE CASCADE,
    condition TEXT NOT NULL, low INTEGER NOT NULL, median INTEGER NOT NULL,
    PRIMARY KEY (isbn13, condition)
  ) STRICT, WITHOUT ROWID;

  -- The event log is the source of truth for inventory; items is a projection of it.
  CREATE TABLE item_events (
    seq INTEGER PRIMARY KEY, item_id TEXT NOT NULL, type TEXT NOT NULL,
    data TEXT NOT NULL CHECK (json_valid(data)), at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX item_events_item ON item_events (item_id, seq);
  CREATE TABLE items (
    id TEXT PRIMARY KEY, isbn13 TEXT, work_key TEXT, title TEXT NOT NULL, title_sort TEXT NOT NULL,
    author_key TEXT, author_name TEXT NOT NULL, author_sort TEXT NOT NULL, cover_url TEXT,
    status TEXT NOT NULL CHECK (status IN ('have','want','sold','skip')), condition TEXT,
    paid_cents INTEGER, sold_cents INTEGER, target_cents INTEGER,
    location TEXT NOT NULL, notes TEXT NOT NULL, added_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    CHECK (isbn13 IS NOT NULL OR work_key IS NOT NULL)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX items_author ON items (status, author_sort, title_sort);
  CREATE INDEX items_title ON items (status, title_sort);
  CREATE INDEX items_added ON items (status, added_at DESC);
  CREATE INDEX items_book ON items (isbn13);
  CREATE INDEX items_work ON items (work_key);
  CREATE INDEX items_author_key ON items (author_key, status);
  `,
  // Accounts. Rows from before accounts carry an empty user_id until the admin account is made and claims them.
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin','member')), disabled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
  ) STRICT;
  CREATE UNIQUE INDEX one_admin ON users (role) WHERE role = 'admin';
  CREATE TABLE sessions (
    token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX sessions_user ON sessions (user_id);
  CREATE TABLE links (
    token TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('setup','reset')),
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL
  ) STRICT, WITHOUT ROWID;

  ALTER TABLE items ADD COLUMN user_id TEXT NOT NULL DEFAULT '';
  ALTER TABLE item_events ADD COLUMN user_id TEXT NOT NULL DEFAULT '';
  ALTER TABLE manual_prices ADD COLUMN user_id TEXT NOT NULL DEFAULT '';
  DROP INDEX items_author; DROP INDEX items_title; DROP INDEX items_added;
  DROP INDEX items_book; DROP INDEX items_work; DROP INDEX items_author_key; DROP INDEX manual_prices_book;
  CREATE INDEX items_author ON items (user_id, status, author_sort, title_sort);
  CREATE INDEX items_title ON items (user_id, status, title_sort);
  CREATE INDEX items_added ON items (user_id, status, added_at DESC);
  CREATE INDEX items_book ON items (user_id, isbn13);
  CREATE INDEX items_work ON items (user_id, work_key);
  CREATE INDEX items_author_key ON items (user_id, author_key, status);
  CREATE INDEX manual_prices_book ON manual_prices (user_id, isbn13);

  CREATE TABLE follows (
    user_id TEXT NOT NULL, author_key TEXT NOT NULL REFERENCES authors(key) ON DELETE CASCADE,
    PRIMARY KEY (user_id, author_key)
  ) STRICT, WITHOUT ROWID;
  INSERT INTO follows SELECT '', key FROM authors WHERE followed = 1;
  ALTER TABLE authors DROP COLUMN followed;

  -- current_values now holds market prices only; prices people noted themselves stay private to them.
  CREATE TABLE noted_values (
    user_id TEXT NOT NULL, isbn13 TEXT NOT NULL REFERENCES books(isbn13) ON DELETE CASCADE,
    condition TEXT NOT NULL, low INTEGER NOT NULL, median INTEGER NOT NULL,
    PRIMARY KEY (user_id, isbn13, condition)
  ) STRICT, WITHOUT ROWID;
  INSERT INTO noted_values
    SELECT '', isbn13, condition, MIN(cents), CAST(ROUND(AVG(CASE WHEN n IN ((c + 1) / 2, (c + 2) / 2) THEN cents END)) AS INTEGER)
    FROM (SELECT isbn13, condition, cents, ROW_NUMBER() OVER w AS n, COUNT(*) OVER (PARTITION BY isbn13, condition) AS c
          FROM manual_prices WINDOW w AS (PARTITION BY isbn13, condition ORDER BY cents))
    GROUP BY isbn13, condition;
  DELETE FROM current_values WHERE NOT EXISTS (
    SELECT 1 FROM price_snapshots s JOIN price_points p ON p.snapshot_id = s.id AND p.kind = 'ask'
    WHERE s.isbn13 = current_values.isbn13 AND p.condition = current_values.condition);
  `,
  // A password the admin picked for someone is temporary: they must choose their own at the next sign-in.
  `ALTER TABLE users ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0`,
  // The front page lists the newest entries whatever their status, which no index covered. Also: caching and suggestions.
  `
  CREATE INDEX items_recent ON items (user_id, added_at DESC);

  -- Answers from other services, so the same question is never asked twice in a week.
  CREATE TABLE api_cache (key TEXT PRIMARY KEY, data TEXT NOT NULL, fetched_at INTEGER NOT NULL) STRICT, WITHOUT ROWID;
  CREATE INDEX api_cache_age ON api_cache (fetched_at);
  -- The latest list of suggestions for each person. stamp says which state of their library it was made from.
  CREATE TABLE recommendations (
    user_id TEXT PRIMARY KEY, picks TEXT NOT NULL CHECK (json_valid(picks)), stamp TEXT NOT NULL, built_at INTEGER NOT NULL
  ) STRICT, WITHOUT ROWID;
  `,
];

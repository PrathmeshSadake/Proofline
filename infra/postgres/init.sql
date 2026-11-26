-- Runs once, when the app-postgres volume is empty.
-- Later changes: docker compose exec app-postgres psql -U postgres -d app

CREATE TABLE IF NOT EXISTS users (
  id            BIGSERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'employee' CHECK (role IN ('employee', 'hr', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS documents (
  doc_id       TEXT PRIMARY KEY,
  source_uri   TEXT NOT NULL UNIQUE,
  filename     TEXT NOT NULL,
  content_hash TEXT,
  version      INT NOT NULL DEFAULT 1,
  status       TEXT NOT NULL DEFAULT 'queued',
  category     TEXT,
  sensitivity  TEXT,
  acl_roles    TEXT[] NOT NULL DEFAULT '{}',
  size_bytes   BIGINT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chunk_parents (
  parent_id TEXT PRIMARY KEY,
  doc_id    TEXT NOT NULL REFERENCES documents(doc_id) ON DELETE CASCADE,
  text      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS chunk_parents_doc ON chunk_parents(doc_id);

CREATE TABLE IF NOT EXISTS handoffs (
  id         BIGSERIAL PRIMARY KEY,
  user_email TEXT,
  question   TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

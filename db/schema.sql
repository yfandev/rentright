-- RentRight database schema (PostgreSQL). Applied to the LingCode Cloud backend schema.
-- Every user-facing table is protected by row-level security keyed on the signed-in
-- user's id (current_setting('app.user_id', true)); the server ALSO filters by user_id
-- in every query (defence in depth).

CREATE TABLE IF NOT EXISTS analyses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL DEFAULT current_setting('app.user_id', true)::uuid,
  title         text NOT NULL DEFAULT 'Rent increase analysis',
  status        text NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft','extracted','analysed','failed')),
  inputs        jsonb NOT NULL DEFAULT '{}'::jsonb,   -- facts supplied by the renter
  extracted     jsonb,                                -- raw extraction output (AI or heuristic)
  confirmed     jsonb,                                -- renter-corrected notice fields
  report        jsonb,                                -- full deterministic report
  paid_at       timestamptz,                          -- reserved: future $9.99 audit payment
  payment_ref   text,                                 -- reserved: payment provider reference
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS analyses_user_created_idx ON analyses (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS documents (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL DEFAULT current_setting('app.user_id', true)::uuid,
  analysis_id       uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  storage_bucket    text NOT NULL,                    -- always a PRIVATE bucket
  storage_path      text NOT NULL,
  filename          text NOT NULL,
  mime_type         text NOT NULL,
  size_bytes        integer NOT NULL,
  sha256            text NOT NULL,
  extraction_method text,
  extracted_text    text,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS documents_analysis_idx ON documents (analysis_id);

CREATE TABLE IF NOT EXISTS evidence (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL DEFAULT current_setting('app.user_id', true)::uuid,
  analysis_id   uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  rule_id       text NOT NULL,
  title         text NOT NULL,
  source_url    text NOT NULL,
  source_title  text NOT NULL,
  retrieved_at  timestamptz NOT NULL,
  retrieval     text NOT NULL,                        -- live | cached | snapshot
  passage       text NOT NULL,
  passage_kind  text NOT NULL DEFAULT 'verbatim',     -- verbatim | paraphrase
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS evidence_analysis_idx ON evidence (analysis_id);

CREATE TABLE IF NOT EXISTS letters (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL DEFAULT current_setting('app.user_id', true)::uuid,
  analysis_id   uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  body          text NOT NULL,
  generated_by  text NOT NULL DEFAULT 'template',     -- template | openai
  saved         boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS letters_analysis_idx ON letters (analysis_id);

CREATE TABLE IF NOT EXISTS audit_events (
  id            bigserial PRIMARY KEY,
  user_id       uuid NOT NULL DEFAULT current_setting('app.user_id', true)::uuid,
  analysis_id   uuid,
  action        text NOT NULL,
  detail        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_user_idx ON audit_events (user_id, created_at DESC);

-- Row-level security: owner-only on every table.
ALTER TABLE analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS analyses_owner ON analyses;
CREATE POLICY analyses_owner ON analyses USING (user_id = current_setting('app.user_id', true)::uuid) WITH CHECK (user_id = current_setting('app.user_id', true)::uuid);
DROP POLICY IF EXISTS documents_owner ON documents;
CREATE POLICY documents_owner ON documents USING (user_id = current_setting('app.user_id', true)::uuid) WITH CHECK (user_id = current_setting('app.user_id', true)::uuid);
DROP POLICY IF EXISTS evidence_owner ON evidence;
CREATE POLICY evidence_owner ON evidence USING (user_id = current_setting('app.user_id', true)::uuid) WITH CHECK (user_id = current_setting('app.user_id', true)::uuid);
DROP POLICY IF EXISTS letters_owner ON letters;
CREATE POLICY letters_owner ON letters USING (user_id = current_setting('app.user_id', true)::uuid) WITH CHECK (user_id = current_setting('app.user_id', true)::uuid);
DROP POLICY IF EXISTS audit_events_owner ON audit_events;
CREATE POLICY audit_events_owner ON audit_events USING (user_id = current_setting('app.user_id', true)::uuid) WITH CHECK (user_id = current_setting('app.user_id', true)::uuid);

-- Used by the API server to verify a session token with the platform (no secret needed).
CREATE OR REPLACE FUNCTION rr_whoami() RETURNS text
LANGUAGE sql STABLE AS $$ SELECT current_setting('app.user_id', true) $$;

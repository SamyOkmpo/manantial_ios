CREATE TABLE IF NOT EXISTS verse_analyses (
  id          UUID        DEFAULT gen_random_uuid() PRIMARY KEY,
  book        TEXT        NOT NULL,
  chapter     INT         NOT NULL,
  verse       INT         NOT NULL,
  version     TEXT        NOT NULL,
  meaning     TEXT        NOT NULL,
  keywords    JSONB       NOT NULL DEFAULT '[]',
  context     JSONB       NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ DEFAULT now(),
  updated_at  TIMESTAMPTZ DEFAULT now(),
  UNIQUE (book, chapter, verse, version)
);

CREATE INDEX IF NOT EXISTS idx_verse_analyses_lookup
  ON verse_analyses (book, chapter, verse, version);

ALTER TABLE verse_analyses ENABLE ROW LEVEL SECURITY;

-- Public read: AI-generated content is shared across all users
CREATE POLICY "verse_analyses_select" ON verse_analyses
  FOR SELECT USING (true);

-- Authenticated users can insert/update (any logged-in user can cache new analyses)
CREATE POLICY "verse_analyses_upsert" ON verse_analyses
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

CREATE POLICY "verse_analyses_update" ON verse_analyses
  FOR UPDATE USING (auth.role() = 'authenticated');

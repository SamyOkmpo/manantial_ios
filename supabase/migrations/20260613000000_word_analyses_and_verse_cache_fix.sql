-- 1. Unify verse_analyses cache: remove version from unique key
--    Keep version column for historical reference but don't key by it.
ALTER TABLE verse_analyses DROP CONSTRAINT IF EXISTS verse_analyses_book_chapter_verse_version_key;
DROP INDEX IF EXISTS idx_verse_analyses_lookup;

-- Remove duplicate rows keeping the earliest created_at per (book,chapter,verse)
DELETE FROM verse_analyses a
USING verse_analyses b
WHERE a.book = b.book
  AND a.chapter = b.chapter
  AND a.verse = b.verse
  AND a.created_at > b.created_at;

ALTER TABLE verse_analyses ADD CONSTRAINT verse_analyses_book_chapter_verse_key
  UNIQUE (book, chapter, verse);

CREATE INDEX IF NOT EXISTS idx_verse_analyses_lookup
  ON verse_analyses (book, chapter, verse);

-- 2. Create word_analyses table for AI dictionary cache
CREATE TABLE IF NOT EXISTS word_analyses (
  id          UUID        DEFAULT gen_random_uuid() PRIMARY KEY,
  strong      TEXT        NOT NULL,
  lang        TEXT        NOT NULL CHECK (lang IN ('he', 'el')),
  explanation TEXT        NOT NULL,
  occurrences TEXT        NOT NULL DEFAULT '',
  related     JSONB       NOT NULL DEFAULT '[]',
  created_at  TIMESTAMPTZ DEFAULT now(),
  updated_at  TIMESTAMPTZ DEFAULT now(),
  UNIQUE (strong, lang)
);

CREATE INDEX IF NOT EXISTS idx_word_analyses_lookup
  ON word_analyses (strong, lang);

ALTER TABLE word_analyses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "word_analyses_select" ON word_analyses
  FOR SELECT USING (true);

CREATE POLICY "word_analyses_insert" ON word_analyses
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

CREATE POLICY "word_analyses_update" ON word_analyses
  FOR UPDATE USING (auth.role() = 'authenticated');

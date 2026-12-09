-- Remove version from verse_analyses: analyses are language-original-based,
-- not tied to any Spanish translation.
ALTER TABLE verse_analyses DROP CONSTRAINT IF EXISTS verse_analyses_book_chapter_verse_version_key;
DROP INDEX IF EXISTS idx_verse_analyses_lookup;

ALTER TABLE verse_analyses ALTER COLUMN version DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_verse_analyses_lookup
  ON verse_analyses (book, chapter, verse);

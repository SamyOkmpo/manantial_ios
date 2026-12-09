-- Add language, text_snapshot, and version to highlights.
-- language: scopes the highlight to a specific Bible language (es, en, …)
-- text_snapshot: the verse text at the time of highlighting
-- version: the Bible version used when highlighting (e.g. RVR60, NVI)

ALTER TABLE highlights ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'es';
ALTER TABLE highlights ADD COLUMN IF NOT EXISTS text_snapshot text;
ALTER TABLE highlights ADD COLUMN IF NOT EXISTS version text;

-- Drop the old unique constraint (user_id, book, chapter, verse) and replace with one
-- that includes language so highlights are scoped per language.
ALTER TABLE highlights DROP CONSTRAINT IF EXISTS highlights_user_id_book_chapter_verse_key;
ALTER TABLE highlights ADD CONSTRAINT highlights_user_id_book_chapter_verse_language_key
  UNIQUE (user_id, book, chapter, verse, language);

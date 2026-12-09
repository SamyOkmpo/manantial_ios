-- Supersedes pending migrations 20260623000001 and 20260625000001.
-- Adds `version` to favorites and highlights so that saves are scoped
-- per Bible version (e.g. RVR60, NVI, NBLA).

-- ─── FAVORITES ────────────────────────────────────────────────────────────────
-- Use empty string (not null) so it works cleanly in unique constraints.
ALTER TABLE public.favorites
  ADD COLUMN IF NOT EXISTS version text NOT NULL DEFAULT '';

-- Replace the old (user_id, book, chapter, verse) unique constraint with one
-- that also includes version, so the same verse can be saved in multiple versions.
ALTER TABLE public.favorites
  DROP CONSTRAINT IF EXISTS favorites_user_id_book_chapter_verse_key;
ALTER TABLE public.favorites
  ADD CONSTRAINT favorites_user_id_book_chapter_verse_version_key
  UNIQUE (user_id, book, chapter, verse, version);

-- ─── HIGHLIGHTS ───────────────────────────────────────────────────────────────
ALTER TABLE public.highlights
  ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'es';
ALTER TABLE public.highlights
  ADD COLUMN IF NOT EXISTS text_snapshot text;
ALTER TABLE public.highlights
  ADD COLUMN IF NOT EXISTS version text NOT NULL DEFAULT '';

-- Drop both old constraints (old one without language, new one with language-only).
ALTER TABLE public.highlights
  DROP CONSTRAINT IF EXISTS highlights_user_id_book_chapter_verse_key;
ALTER TABLE public.highlights
  DROP CONSTRAINT IF EXISTS highlights_user_id_book_chapter_verse_language_key;
ALTER TABLE public.highlights
  ADD CONSTRAINT highlights_user_id_book_chapter_verse_language_version_key
  UNIQUE (user_id, book, chapter, verse, language, version);

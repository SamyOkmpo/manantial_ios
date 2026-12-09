-- Track which Bible version was active when a note was created.
ALTER TABLE notes ADD COLUMN IF NOT EXISTS version text;

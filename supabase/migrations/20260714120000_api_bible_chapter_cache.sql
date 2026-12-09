-- Server-side cache of API.Bible chapter responses.
--
-- Why: every reader/compare/home/push request for a licensed version (NTV,
-- LBLA, NBLA, PDT, Simple) hit api.scripture.api.bible directly, burning the
-- monthly quota. API.Bible's terms explicitly allow caching as long as the
-- content is refreshed at least every 30 days (they recommend 14) and no more
-- than 500 consecutive verses are stored per unit — a per-chapter cache with a
-- 14-day TTL complies (the longest chapter, Psalm 119, has 176 verses).
-- See https://docs.api.bible/common-questions/
--
-- Reads/writes happen only from server functions using the service role key,
-- so RLS is enabled with NO policies: clients can never touch this table.

create table if not exists public.api_bible_chapters (
  bible_id text not null,
  chapter_id text not null, -- USFM id, e.g. "JHN.3"
  content jsonb not null, -- Chapter shape from src/lib/bible.ts
  fetched_at timestamptz not null default now(),
  primary key (bible_id, chapter_id)
);

alter table public.api_bible_chapters enable row level security;

comment on table public.api_bible_chapters is
  'Cache of API.Bible chapter payloads (14-day TTL enforced in src/lib/apibible-server.ts). Service role only.';

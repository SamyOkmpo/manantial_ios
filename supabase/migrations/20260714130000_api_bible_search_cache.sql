-- Server-side cache of API.Bible /search results, mirroring
-- api_bible_chapters (20260714120000): searchVerses hit
-- api.scripture.api.bible/search directly on every query with no caching at
-- all, unlike the reader path. Same text in, same verses out (scripture
-- doesn't change), so a query is safe to cache like a chapter.
--
-- Reads/writes happen only from server functions using the service role key,
-- so RLS is enabled with NO policies: clients can never touch this table.

create table if not exists public.api_bible_search_cache (
  bible_id text not null,
  query_key text not null, -- trimmed + lowercased search query
  results jsonb not null, -- VerseSearchResult[] from src/lib/bible.functions.ts
  fetched_at timestamptz not null default now(),
  primary key (bible_id, query_key)
);

alter table public.api_bible_search_cache enable row level security;

comment on table public.api_bible_search_cache is
  'Cache of API.Bible /search payloads (30-day TTL enforced in src/lib/apibible-server.ts). Service role only.';

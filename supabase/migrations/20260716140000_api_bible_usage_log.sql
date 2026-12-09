-- Logs every REAL outbound call to api.scripture.api.bible (cache misses
-- only — cache hits never touch API.Bible and don't count against quota).
-- Lets the admin Analytics page show exactly what's consuming the monthly
-- call budget: how many calls, on which version, for which chapter/search,
-- and when.
--
-- Written only from src/lib/apibible-server.ts using the service role key
-- (same trust boundary as api_bible_chapters/api_bible_search_cache), so RLS
-- has no insert policy for regular clients. Admins can read it from the
-- Analytics page via the is_admin() policy below.

create table if not exists public.api_bible_usage_log (
  id bigint generated always as identity primary key,
  called_at timestamptz not null default now(),
  kind text not null check (kind in ('chapter', 'search', 'list')),
  bible_id text not null,
  -- USFM chapter id ("JHN.3") for kind='chapter', the search query for
  -- kind='search', the language code for kind='list'.
  resource text not null
);

alter table public.api_bible_usage_log enable row level security;

drop policy if exists "api_bible_usage_log_select_admin" on public.api_bible_usage_log;
create policy "api_bible_usage_log_select_admin"
  on public.api_bible_usage_log for select
  using (public.is_admin());

create index if not exists api_bible_usage_log_called_at_idx
  on public.api_bible_usage_log (called_at desc);

comment on table public.api_bible_usage_log is
  'Log of real API.Bible network calls (cache misses). Service role writes, admins read.';

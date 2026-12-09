-- Idempotent repair for tables that never reached production.
--
-- The production schema was assembled by the Lovable editor rather than by
-- running these migration files in order, so several tables that live only in
-- migrations were missing (confirmed by comparing information_schema.tables
-- against the repo). The baseline job then marked every migration as applied,
-- so `db push` will not recreate them. This migration recreates each missing
-- table and its RLS policies with create-if-not-exists / drop-then-create, so
-- it is safe whether or not the originals ever ran.
--
-- Missing tables repaired here:
--   * theme_verses               — its original policy referenced a nonexistent
--                                  profiles.is_admin column, so the migration
--                                  errored and the table was never created;
--                                  recreated with the correct role = 'admin'.
--   * reader_custom_fonts        — admin-managed global reader fonts.
--   * scheduled_daily_devotionals — admin-scheduled daily devotionals.

-- ── theme_verses ─────────────────────────────────────────────────────────────
create table if not exists public.theme_verses (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null,
  chapter    int  not null,
  verse      int  not null,
  category   text not null,
  created_at timestamptz default now(),
  unique (slug, chapter, verse, category)
);

alter table public.theme_verses enable row level security;

drop policy if exists "Public read" on public.theme_verses;
create policy "Public read" on public.theme_verses for select using (true);

drop policy if exists "Admin write" on public.theme_verses;
create policy "Admin write" on public.theme_verses for all using (
  exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
);

-- ── reader_custom_fonts ──────────────────────────────────────────────────────
create table if not exists public.reader_custom_fonts (
  id            text primary key,
  label         text not null,
  family        text not null,
  data_url      text not null,
  format        text not null,
  display_order integer not null default 999,
  created_at    timestamptz not null default now()
);

alter table public.reader_custom_fonts enable row level security;

drop policy if exists "public_read_reader_custom_fonts" on public.reader_custom_fonts;
create policy "public_read_reader_custom_fonts"
  on public.reader_custom_fonts for select using (true);

drop policy if exists "admin_write_reader_custom_fonts" on public.reader_custom_fonts;
create policy "admin_write_reader_custom_fonts"
  on public.reader_custom_fonts for all using (
    exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
  );

-- ── scheduled_daily_devotionals ──────────────────────────────────────────────
create table if not exists public.scheduled_daily_devotionals (
  id             uuid primary key default gen_random_uuid(),
  scheduled_date date not null unique,
  devotional_id  uuid not null references public.devotionals(id) on delete cascade,
  updated_at     timestamptz default now()
);

alter table public.scheduled_daily_devotionals enable row level security;

drop policy if exists "Public can read scheduled devotionals" on public.scheduled_daily_devotionals;
create policy "Public can read scheduled devotionals"
  on public.scheduled_daily_devotionals for select
  to public using (true);

drop policy if exists "Admins can manage scheduled devotionals" on public.scheduled_daily_devotionals;
create policy "Admins can manage scheduled devotionals"
  on public.scheduled_daily_devotionals for all
  to authenticated
  using  (exists (select 1 from public.profiles where id = auth.uid() and role = 'admin'))
  with check (exists (select 1 from public.profiles where id = auth.uid() and role = 'admin'));

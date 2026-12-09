-- Idempotent repair for custom_highlight_colors.
--
-- The original 20260612000000_custom_highlight_colors migration was recorded
-- as applied by the one-time baseline job, but the table never actually
-- existed in production (the reader reported "Could not find the table
-- 'public.custom_highlight_colors' in the schema cache"). This migration
-- recreates the table and its RLS policies only if they are missing, so it is
-- safe whether or not the original ever ran.

create table if not exists public.custom_highlight_colors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  hex text not null check (hex ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz not null default now()
);

alter table public.custom_highlight_colors enable row level security;

drop policy if exists "custom_colors_select_own" on public.custom_highlight_colors;
create policy "custom_colors_select_own" on public.custom_highlight_colors
  for select using (auth.uid() = user_id);

drop policy if exists "custom_colors_insert_own" on public.custom_highlight_colors;
create policy "custom_colors_insert_own" on public.custom_highlight_colors
  for insert with check (auth.uid() = user_id);

drop policy if exists "custom_colors_delete_own" on public.custom_highlight_colors;
create policy "custom_colors_delete_own" on public.custom_highlight_colors
  for delete using (auth.uid() = user_id);

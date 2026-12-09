create table public.custom_highlight_colors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  hex text not null check (hex ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz not null default now()
);

alter table public.custom_highlight_colors enable row level security;

create policy "custom_colors_select_own" on public.custom_highlight_colors
  for select using (auth.uid() = user_id);

create policy "custom_colors_insert_own" on public.custom_highlight_colors
  for insert with check (auth.uid() = user_id);

create policy "custom_colors_delete_own" on public.custom_highlight_colors
  for delete using (auth.uid() = user_id);

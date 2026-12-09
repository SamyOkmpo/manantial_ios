create table if not exists theme_verses (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null,
  chapter     int  not null,
  verse       int  not null,
  category    text not null,
  created_at  timestamptz default now(),
  unique (slug, chapter, verse, category)
);

alter table theme_verses enable row level security;
create policy "Public read" on theme_verses for select using (true);
create policy "Admin write" on theme_verses for all using (
  exists (select 1 from profiles where id = auth.uid() and is_admin = true)
);

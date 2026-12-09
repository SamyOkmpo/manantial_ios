create table if not exists bible_versions_config (
  version_id    text primary key,
  enabled       boolean     not null default true,
  display_order integer     not null default 999,
  is_default    boolean     not null default false,
  updated_at    timestamptz not null default now()
);

alter table bible_versions_config enable row level security;

-- Anyone can read (needed for the version selector to work without auth)
create policy "Public read bible_versions_config"
  on bible_versions_config for select using (true);

-- Only admins can write
create policy "Admin write bible_versions_config"
  on bible_versions_config for all using (
    exists (select 1 from profiles where id = auth.uid() and role = 'admin')
  );

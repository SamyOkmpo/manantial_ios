-- Reader font configuration managed by admins.
-- Controls which built-in fonts are visible, their display order, and the global default.

create table if not exists reader_fonts_config (
  font_id       text primary key,
  enabled       boolean     not null default true,
  display_order integer     not null default 999,
  is_default    boolean     not null default false,
  updated_at    timestamptz not null default now()
);

alter table reader_fonts_config enable row level security;

-- Anyone can read (needed for font selector in the reader without requiring auth)
create policy "Public read reader_fonts_config"
  on reader_fonts_config for select using (true);

-- Only admins can write
create policy "Admin write reader_fonts_config"
  on reader_fonts_config for all using (
    exists (select 1 from profiles where id = auth.uid() and role = 'admin')
  );

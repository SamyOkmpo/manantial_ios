-- App-wide configuration stored as key/value pairs.
-- Only admins can read or write. Single row per key.

create table if not exists app_config (
  key   text primary key,
  value text not null default '',
  updated_at timestamptz not null default now()
);

alter table app_config enable row level security;

-- Only admins can read or modify config
create policy "admins_all" on app_config
  for all
  using (
    exists (
      select 1 from profiles
      where id = auth.uid() and role = 'admin'
    )
  )
  with check (
    exists (
      select 1 from profiles
      where id = auth.uid() and role = 'admin'
    )
  );

-- Seed default values
insert into app_config (key, value) values
  ('app_name',            'Manantial'),
  ('app_tagline',         'Biblia minimalista en español'),
  ('pwa_theme_color',     '#7c3aed'),
  ('pwa_background_color','#ffffff'),
  ('og_image_url',        ''),
  ('pwa_icon_url',        ''),
  ('maintenance_mode',    'false'),
  ('maintenance_message', 'Estamos realizando mantenimiento. Vuelve pronto.')
on conflict (key) do nothing;

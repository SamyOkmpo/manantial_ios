-- Tabla para versículos diarios programados por los admins
create table if not exists scheduled_daily_verses (
  id uuid primary key default gen_random_uuid(),
  scheduled_date date not null unique,
  slug text not null,
  chapter integer not null,
  verse integer not null,
  category text not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Solo admins pueden leer y escribir
alter table scheduled_daily_verses enable row level security;

create policy "Admin full access on scheduled_daily_verses"
  on scheduled_daily_verses
  for all
  to authenticated
  using (
    exists (
      select 1 from profiles where id = auth.uid() and role = 'admin'
    )
  )
  with check (
    exists (
      select 1 from profiles where id = auth.uid() and role = 'admin'
    )
  );

-- Lectura pública para que el home page pueda leer el versículo del día
create policy "Public read scheduled_daily_verses"
  on scheduled_daily_verses
  for select
  to anon, authenticated
  using (true);

create table if not exists scheduled_daily_inspirations (
  id uuid primary key default gen_random_uuid(),
  scheduled_date date not null unique,
  phrase text not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table scheduled_daily_inspirations enable row level security;

create policy "Admin full access on scheduled_daily_inspirations"
  on scheduled_daily_inspirations
  for all
  to authenticated
  using (
    exists (select 1 from profiles where id = auth.uid() and role = 'admin')
  )
  with check (
    exists (select 1 from profiles where id = auth.uid() and role = 'admin')
  );

create policy "Public read scheduled_daily_inspirations"
  on scheduled_daily_inspirations
  for select
  to anon, authenticated
  using (true);

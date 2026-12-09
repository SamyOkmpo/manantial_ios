-- Global custom fonts added by admins, available to all users in the reader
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

-- Anyone can read global custom fonts
create policy "public_read_reader_custom_fonts"
  on public.reader_custom_fonts for select
  using (true);

-- Only admins can write
create policy "admin_write_reader_custom_fonts"
  on public.reader_custom_fonts for all
  using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin'
    )
  );

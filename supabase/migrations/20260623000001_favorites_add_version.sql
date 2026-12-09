alter table public.favorites
  add column if not exists version text;

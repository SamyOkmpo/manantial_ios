-- Posición de lectura: el último capítulo ABIERTO por el usuario, separada de
-- reading_progress (capítulos completados). Alimenta "Continuar leyendo" y
-- "Tu lectura de hoy" aunque el capítulo no se haya terminado de leer — antes
-- la tarjeta apuntaba al último capítulo completado y "perdía" las lecturas a
-- medias. Una sola fila por usuario (se sobreescribe en cada apertura).
create table if not exists public.reading_position (
  user_id uuid primary key references auth.users(id) on delete cascade,
  book text not null,
  chapter integer not null,
  updated_at timestamptz not null default now()
);

alter table public.reading_position enable row level security;

drop policy if exists "rpos_select_own" on public.reading_position;
create policy "rpos_select_own" on public.reading_position
  for select using (auth.uid() = user_id);

drop policy if exists "rpos_insert_own" on public.reading_position;
create policy "rpos_insert_own" on public.reading_position
  for insert with check (auth.uid() = user_id);

drop policy if exists "rpos_update_own" on public.reading_position;
create policy "rpos_update_own" on public.reading_position
  for update using (auth.uid() = user_id);

drop policy if exists "rpos_delete_own" on public.reading_position;
create policy "rpos_delete_own" on public.reading_position
  for delete using (auth.uid() = user_id);

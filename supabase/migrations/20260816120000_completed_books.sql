-- completed_books: registra qué libros ha LEÍDO ENTEROS cada usuario (todos
-- sus capítulos marcados en reading_progress), para celebrar ese momento una
-- sola vez. La detección vive en registerBookCompletion (server fn): al
-- completar un capítulo comprueba si ese libro quedó completo y, si es la
-- primera vez, inserta aquí y devuelve los datos para la tarjeta de
-- celebración en el lector.
--
-- Idempotente (if not exists / drop policy if exists) porque las migraciones se
-- aplican con `supabase db push --linked` en cada push a main.

create table if not exists public.completed_books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book text not null,
  completed_at timestamptz not null default now(),
  unique (user_id, book)
);

alter table public.completed_books enable row level security;

drop policy if exists "cb_select_own" on public.completed_books;
create policy "cb_select_own" on public.completed_books for select using (auth.uid() = user_id);

drop policy if exists "cb_insert_own" on public.completed_books;
create policy "cb_insert_own" on public.completed_books for insert with check (auth.uid() = user_id);

drop policy if exists "cb_delete_own" on public.completed_books;
create policy "cb_delete_own" on public.completed_books for delete using (auth.uid() = user_id);

create index if not exists completed_books_user_idx on public.completed_books(user_id);

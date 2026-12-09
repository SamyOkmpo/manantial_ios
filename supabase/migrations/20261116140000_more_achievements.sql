-- Logros nuevos (nov. 2026): devocionales, escuchar capítulos, meta diaria,
-- primer amigo y primer comentario. Idempotente (ver CLAUDE.md).
--
-- Los devocionales leídos y los capítulos escuchados NO se guardaban (solo el
-- día, para la racha): estas tablas empiezan a contar desde hoy, no hacia atrás.

-- ── Devocionales leídos ───────────────────────────────────────────────────
-- Una fila por devocional y día local (releer otro día cuenta para la
-- constancia devocional, no como devocional nuevo).
create table if not exists public.devotional_reads (
  user_id uuid not null references auth.users(id) on delete cascade,
  devotional_id uuid not null references public.devotionals(id) on delete cascade,
  day date not null,
  read_at timestamptz not null default now(),
  primary key (user_id, devotional_id, day)
);
create index if not exists devotional_reads_user_day_idx on public.devotional_reads (user_id, day);

alter table public.devotional_reads enable row level security;
drop policy if exists "devotional_reads_select_own" on public.devotional_reads;
create policy "devotional_reads_select_own" on public.devotional_reads
  for select using (auth.uid() = user_id);
grant select on public.devotional_reads to authenticated;

-- El cliente solo escribe por aquí (con su propio id y un día razonable).
create or replace function public.record_devotional_read(p_devotional uuid, p_day date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  -- El día lo pone el teléfono (huso local); se acepta ±1 día del servidor.
  if p_day is null or abs(p_day - (now() at time zone 'utc')::date) > 1 then
    p_day := (now() at time zone 'utc')::date;
  end if;
  insert into public.devotional_reads (user_id, devotional_id, day)
  select auth.uid(), d.id, p_day
    from public.devotionals d
   where d.id = p_devotional
  on conflict do nothing;
end;
$$;
revoke all on function public.record_devotional_read(uuid, date) from public, anon;
grant execute on function public.record_devotional_read(uuid, date) to authenticated;

-- ── Capítulos escuchados enteros («Escuchar capítulo») ────────────────────
create table if not exists public.chapter_listens (
  user_id uuid not null references auth.users(id) on delete cascade,
  book text not null,
  chapter int not null,
  day date not null,
  listened_at timestamptz not null default now(),
  primary key (user_id, book, chapter, day)
);

alter table public.chapter_listens enable row level security;
drop policy if exists "chapter_listens_select_own" on public.chapter_listens;
create policy "chapter_listens_select_own" on public.chapter_listens
  for select using (auth.uid() = user_id);
grant select on public.chapter_listens to authenticated;

create or replace function public.record_chapter_listen(p_book text, p_chapter int, p_day date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p_book is null or length(p_book) > 40
     or p_chapter is null or p_chapter < 1 or p_chapter > 150 then
    return;
  end if;
  if p_day is null or abs(p_day - (now() at time zone 'utc')::date) > 1 then
    p_day := (now() at time zone 'utc')::date;
  end if;
  insert into public.chapter_listens (user_id, book, chapter, day)
  values (auth.uid(), p_book, p_chapter, p_day)
  on conflict do nothing;
end;
$$;
revoke all on function public.record_chapter_listen(text, int, date) from public, anon;
grant execute on function public.record_chapter_listen(text, int, date) to authenticated;

-- ── Cifras de los logros nuevos ───────────────────────────────────────────
-- Filtra SIEMPRE por auth.uid() (no confiar en RLS: los admins pueden leer
-- tablas ajenas y antes eso inflaba los logros; ver 20260925120000).
create or replace function public.get_extra_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with dev_days as (
    select distinct day from public.devotional_reads where user_id = auth.uid()
  ),
  dev_runs as (
    select count(*)::int as n
      from (select day, day - (row_number() over (order by day))::int as grp from dev_days) t
     group by grp
  )
  select jsonb_build_object(
    'devotionals', (
      select count(distinct devotional_id)::int from public.devotional_reads
       where user_id = auth.uid()
    ),
    'devotionalStreak', coalesce((select max(n) from dev_runs), 0),
    'listened', (
      select count(*)::int from public.chapter_listens where user_id = auth.uid()
    ),
    -- Días con 2 capítulos o más (la «doble porción»).
    'goalDays', (
      select count(*)::int from (
        select day from public.chapter_reads where user_id = auth.uid()
         group by day having count(*) >= 2
      ) g
    ),
    'friends', (
      select count(*)::int from public.friendships
       where status = 'accepted' and auth.uid() in (requester_id, addressee_id)
    ),
    'comments', (
      select count(*)::int from public.community_post_comments where user_id = auth.uid()
    )
  );
$$;
revoke all on function public.get_extra_stats() from public, anon;
grant execute on function public.get_extra_stats() to authenticated;

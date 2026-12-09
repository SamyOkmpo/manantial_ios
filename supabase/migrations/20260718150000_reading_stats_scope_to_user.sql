-- get_reading_stats: filtrar SIEMPRE por el usuario autenticado.
--
-- (Renombrada desde 20260718090000: ese timestamp ordenaba ANTES de
-- 20260718120000, ya aplicada en remoto, y `db push` la rechazó — el
-- workflow de migraciones falló y la versión corregida nunca llegó a la
-- base. Nunca se aplicó con el nombre viejo, así que renombrar es seguro.)
--
-- La función es security invoker y leía reading_progress sin
-- "where user_id = auth.uid()", confiando en que RLS solo expone filas
-- propias. Eso dejó de ser cierto en 20260716130000: las políticas
-- rp_select_admin, etc. dan SELECT global a los admins (dashboard de
-- Analytics), y las políticas permisivas se combinan con OR. Resultado: para
-- una cuenta admin esta RPC agregaba las lecturas de TODA la base — la
-- cuadrícula del libro mostraba como leídos capítulos que el admin nunca
-- abrió (lecturas de otros usuarios), y chaptersRead contaba filas en vez de
-- capítulos (el mismo capítulo leído por dos usuarios sumaba dos: "11/16"
-- con solo 9 capítulos distintos). Los logros del admin también se
-- calculaban sobre esos datos globales (syncAchievements usa esta RPC).
--
-- Además los conteos pasan a DISTINCT, para que chaptersRead/uniqueChapters
-- no puedan divergir de readChaptersList bajo ninguna circunstancia.

create or replace function public.get_reading_stats(p_tz_offset_min integer default 0)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with offs as (
    select make_interval(mins => greatest(-840, least(840, p_tz_offset_min))) as tz
  ),
  rows_ as (
    select book, chapter, read_at
    from reading_progress
    where user_id = auth.uid()
  ),
  per_book as (
    select
      book,
      count(distinct chapter)::int as chapters_read,
      (array_agg(chapter order by read_at desc))[1] as last_read_chapter,
      jsonb_agg(distinct chapter) as read_chapters_list
    from rows_
    group by book
  ),
  last_row as (
    select book, chapter, read_at from rows_ order by read_at desc limit 1
  )
  select jsonb_build_object(
    'totalReads', (select count(*) from rows_),
    'uniqueChapters', (select count(distinct (book, chapter)) from rows_),
    'uniqueBooks', (select count(*) from per_book),
    -- Días de lectura: la tabla reading_days es la fuente de verdad (registra
    -- el día LOCAL real aunque la lectura se sincronice al día siguiente o el
    -- capítulo se relea); los días previos a esa tabla se derivan de read_at.
    'readDayKeys', coalesce(
      (
        select jsonb_agg(day order by day)
        from (
          select distinct to_char((r.read_at + o.tz)::date, 'YYYY-MM-DD') as day
          from rows_ r, offs o
          union
          select to_char(rd.day, 'YYYY-MM-DD') as day
          from reading_days rd
          where rd.user_id = auth.uid()
        ) days
      ),
      '[]'::jsonb
    ),
    'lastCompleted', (
      select jsonb_build_object('book', book, 'chapter', chapter, 'at', read_at)
      from last_row
    ),
    'booksProgress', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'book', book,
            'chaptersRead', chapters_read,
            'lastReadChapter', last_read_chapter,
            'readChaptersList', read_chapters_list
          )
        )
        from per_book
      ),
      '[]'::jsonb
    )
  );
$$;

revoke execute on function public.get_reading_stats(integer) from public, anon;
grant execute on function public.get_reading_stats(integer) to authenticated;

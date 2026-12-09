-- get_reading_stats: agrega el historial de lectura del usuario EN SQL.
--
-- Antes getReadingStats (src/lib/bible.functions.ts) y syncAchievements
-- (src/lib/achievements.functions.ts) descargaban hasta 2000 filas crudas de
-- reading_progress en CADA llamada (varias pantallas, cada pocos minutos, por
-- usuario) solo para contar capítulos/libros en JavaScript. Con esta RPC el
-- mismo cálculo viaja como un jsonb de unos pocos KB: el egress de Supabase
-- deja de crecer con el historial del lector, y desaparece el tope de 2000
-- filas (los veteranos con más de 2000 capítulos tenían stats truncadas).
--
-- security invoker: corre con el rol del usuario autenticado, así que las
-- políticas RLS de reading_progress ya limitan todo a sus propias filas.
--
-- p_tz_offset_min: minutos al ESTE de UTC del dispositivo (el cliente manda
-- -new Date().getTimezoneOffset()), para que los días de lectura
-- (read_day_keys) se agrupen por día LOCAL del usuario — misma semántica que
-- src/lib/day.ts en el cliente.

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
    select book, chapter, read_at from reading_progress
  ),
  per_book as (
    select
      book,
      count(*)::int as chapters_read,
      (array_agg(chapter order by read_at desc))[1] as last_read_chapter,
      jsonb_agg(chapter) as read_chapters_list
    from rows_
    group by book
  ),
  last_row as (
    select book, chapter, read_at from rows_ order by read_at desc limit 1
  )
  select jsonb_build_object(
    'totalReads', (select count(*) from rows_),
    'uniqueChapters', (select count(*) from rows_),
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

-- Solo usuarios autenticados (RLS deja vacío el resultado para anon de todas
-- formas, pero no hay motivo para exponerla).
revoke execute on function public.get_reading_stats(integer) from public, anon;
grant execute on function public.get_reading_stats(integer) to authenticated;

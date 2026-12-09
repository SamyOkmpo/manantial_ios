-- Amplía get_engagement_stats con chaptersThisMonth: capítulos leídos en el mes
-- LOCAL en curso, para el "reto del mes" (src/lib/challenges.ts). Idempotente
-- (create or replace); mantiene todos los campos anteriores intactos.
--
-- El mes se calcula en el huso del usuario: se normaliza read_at a UTC, se
-- desplaza p_tz_offset_min y se compara date_trunc('month') contra el "ahora"
-- desplazado igual — así el corte de mes coincide con el reloj del dispositivo.

create or replace function public.get_engagement_stats(p_tz_offset_min integer default 0)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with offs as (
    select make_interval(mins => greatest(-840, least(840, p_tz_offset_min))) as tz
  ),
  now_local as (
    select (now() at time zone 'UTC') + (select tz from offs) as ts
  ),
  shifted as (
    select (rp.read_at at time zone 'UTC') + o.tz as ts
    from reading_progress rp, offs o
  ),
  per_day as (
    select ts::date as d, count(*)::int as n
    from shifted
    group by ts::date
  )
  select jsonb_build_object(
    'highlights',       (select count(*)::int from highlights),
    'notes',            (select count(*)::int from notes),
    'favorites',        (select count(*)::int from favorites),
    'favoriteBooks',    (select count(distinct book)::int from favorites),
    'maxChaptersInDay', coalesce((select max(n) from per_day), 0),
    'readWeekend',      coalesce((select bool_or(extract(dow from ts) in (0, 6)) from shifted), false),
    'earlyBird',        coalesce((select bool_or(extract(hour from ts) < 7) from shifted), false),
    'nightOwl',         coalesce((select bool_or(extract(hour from ts) >= 22) from shifted), false),
    'chaptersThisMonth', coalesce((
      select count(*)::int
      from shifted
      where date_trunc('month', ts) = date_trunc('month', (select ts from now_local))
    ), 0)
  );
$$;

revoke execute on function public.get_engagement_stats(integer) from public, anon;
grant execute on function public.get_engagement_stats(integer) to authenticated;

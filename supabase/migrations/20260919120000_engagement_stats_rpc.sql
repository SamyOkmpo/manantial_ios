-- get_engagement_stats: señales para los logros de INTERACCIÓN y RITMO.
--
-- Cuenta subrayados/notas/favoritos del usuario y deriva unas señales de hábito
-- (máximo de capítulos leídos en un mismo día, si ha leído en fin de semana, de
-- madrugada o de noche). Mismo patrón que get_reading_stats: agrega en SQL y
-- devuelve un jsonb minúsculo, así el egress no crece con el historial.
--
-- security invoker: corre con el rol del usuario autenticado, de modo que las
-- políticas RLS "_select_own" de highlights/notes/favorites/reading_progress ya
-- limitan cada COUNT a las filas del propio usuario (verificado: las cuatro
-- tablas tienen RLS con auth.uid() = user_id).
--
-- p_tz_offset_min: minutos al ESTE de UTC del dispositivo (el cliente manda
-- -new Date().getTimezoneOffset()). Se normaliza read_at a UTC y se desplaza al
-- huso del usuario para que "un día", "fin de semana" y las horas se midan en
-- hora LOCAL sin depender del TimeZone de la sesión de Postgres.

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
    'nightOwl',         coalesce((select bool_or(extract(hour from ts) >= 22) from shifted), false)
  );
$$;

-- Solo usuarios autenticados (RLS deja vacío para anon igualmente).
revoke execute on function public.get_engagement_stats(integer) from public, anon;
grant execute on function public.get_engagement_stats(integer) to authenticated;

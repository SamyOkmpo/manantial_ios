-- get_engagement_stats: filtrar SIEMPRE por el usuario autenticado.
--
-- Mismo fallo que se corrigió en get_reading_stats (20260718150000): la
-- función es security invoker y contaba highlights/notes/favorites y leía
-- reading_progress SIN "where user_id = auth.uid()", confiando en que RLS
-- solo expone filas propias. Pero las políticas *_select_admin
-- (20260716130000) dan SELECT global a los admins, así que para una cuenta
-- admin la RPC agregaba los datos de TODA la base: "Cofre lleno" (50
-- favoritos) con los favoritos de todos, "Madrugador" porque ALGÚN usuario
-- leyó antes de las 7, etc. Estuvo latente mientras la migración no se
-- aplicaba (se usaba el fallback computeEngagementLegacy, que sí filtra) y
-- saltó el 24 de sept. al desbloquearse las migraciones.
--
-- Idempotente: create or replace + un delete que solo quita filas que los
-- datos propios del usuario no justifican.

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
    where rp.user_id = auth.uid()
  ),
  per_day as (
    select ts::date as d, count(*)::int as n
    from shifted
    group by ts::date
  )
  select jsonb_build_object(
    'highlights',       (select count(*)::int from highlights where user_id = auth.uid()),
    'notes',            (select count(*)::int from notes where user_id = auth.uid()),
    'favorites',        (select count(*)::int from favorites where user_id = auth.uid()),
    'favoriteBooks',    (select count(distinct book)::int from favorites where user_id = auth.uid()),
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

-- Limpieza: quitar los logros de interacción/ritmo que se otorgaron a admins
-- con los datos globales desde que la versión sin filtro llegó a la base
-- (24-sep-2026 ~22:29 UTC) y que sus datos PROPIOS no justifican. Si alguno sí
-- lo merece, se conserva (no se vuelve a celebrar). Las horas se evalúan en el
-- huso guardado en su suscripción push; sin ella, UTC-5.
with admins as (
  select p.id as user_id,
         make_interval(mins => coalesce(
           (select ps.tz_offset_min from public.push_subscriptions ps
             where ps.user_id = p.id limit 1), -300)) as tz
  from public.profiles p
  where p.role = 'admin'
),
own as (
  select a.user_id,
    (select count(*) from public.highlights h where h.user_id = a.user_id) as highlights,
    (select count(*) from public.notes n where n.user_id = a.user_id) as notes,
    (select count(*) from public.favorites f where f.user_id = a.user_id) as favorites,
    (select count(distinct f.book) from public.favorites f where f.user_id = a.user_id) as favorite_books,
    coalesce((select max(c) from (
      select count(*) as c from public.reading_progress rp where rp.user_id = a.user_id
      group by ((rp.read_at at time zone 'UTC') + a.tz)::date) d), 0) as max_in_day,
    coalesce((select bool_or(extract(dow from (rp.read_at at time zone 'UTC') + a.tz) in (0, 6))
      from public.reading_progress rp where rp.user_id = a.user_id), false) as weekend,
    coalesce((select bool_or(extract(hour from (rp.read_at at time zone 'UTC') + a.tz) < 7)
      from public.reading_progress rp where rp.user_id = a.user_id), false) as early,
    coalesce((select bool_or(extract(hour from (rp.read_at at time zone 'UTC') + a.tz) >= 22)
      from public.reading_progress rp where rp.user_id = a.user_id), false) as night
  from admins a
)
delete from public.user_achievements ua
using own o
where ua.user_id = o.user_id
  and ua.unlocked_at >= timestamptz '2026-09-24 22:00:00+00'
  and not case ua.achievement_id
    when 'primer-trazo'     then o.highlights >= 1
    when 'subrayados-10'    then o.highlights >= 10
    when 'iluminado'        then o.highlights >= 50
    when 'subrayados-200'   then o.highlights >= 200
    when 'subrayados-1000'  then o.highlights >= 1000
    when 'escriba'          then o.notes >= 1
    when 'notas-10'         then o.notes >= 10
    when 'diario-del-alma'  then o.notes >= 25
    when 'notas-100'        then o.notes >= 100
    when 'notas-500'        then o.notes >= 500
    when 'favoritos-1'      then o.favorites >= 1
    when 'tesoro-guardado'  then o.favorites >= 10
    when 'favoritos-50'     then o.favorites >= 50
    when 'favoritos-200'    then o.favorites >= 200
    when 'coleccionista'    then o.favorite_books >= 10
    when 'doble-jornada'    then o.max_in_day >= 5
    when 'dia-de-reposo'    then o.weekend
    when 'madrugador'       then o.early
    when 'antes-de-dormir'  then o.night
    else true
  end;

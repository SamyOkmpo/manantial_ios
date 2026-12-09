-- admin_analytics_summary: todos los agregados de la página /admin/analytics
-- calculados EN SQL, en una sola llamada.
--
-- Antes la página descargaba tablas completas (streaks, user_achievements,
-- push_subscriptions), 5000 filas de reading_progress y hasta 10000 del log
-- de API.Bible en cada visita — y se auto-refrescaba cada 30 s. Ese egress
-- crece linealmente con los usuarios; los agregados en cambio pesan ~2 KB.
--
-- security definer para poder agregar sobre las tablas de todos los usuarios
-- sin depender de las políticas admin fila-a-fila; el acceso se protege con
-- el mismo public.is_admin() que usan esas políticas.
--
-- p_tz_offset_min: minutos al este de UTC del admin, para que "hoy", "ayer" y
-- los buckets por día coincidan con su calendario local (src/lib/day.ts).

create or replace function public.admin_analytics_summary(p_tz_offset_min integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  tz interval := make_interval(mins => greatest(-840, least(840, p_tz_offset_min)));
  local_today date;
  today_start timestamptz;
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  local_today := (now() + tz)::date;
  today_start := local_today::timestamp - tz; -- medianoche local como instante

  select jsonb_build_object(
    'totalUsers', (select count(*) from profiles),
    'newUsersMonth', (select count(*) from profiles where created_at >= now() - interval '30 days'),
    'newUsersByDay', coalesce(
      (
        select jsonb_object_agg(day, cnt) from (
          select to_char((created_at + tz)::date, 'YYYY-MM-DD') as day, count(*)::int as cnt
          from profiles
          where created_at >= now() - interval '14 days'
          group by 1
        ) t
      ),
      '{}'::jsonb
    ),

    'readingsToday', (select count(*) from reading_progress where read_at >= today_start),
    'readingsWeek', (select count(*) from reading_progress where read_at >= now() - interval '7 days'),
    'uniqueReaders', (
      select count(distinct user_id) from reading_progress
      where read_at >= now() - interval '7 days'
    ),
    -- Muestra reciente (mismas 5000 filas que antes bajaba el cliente), pero
    -- agregada aquí: solo viajan los tops.
    'topChapters', coalesce(
      (
        select jsonb_agg(jsonb_build_object('book', book, 'chapter', chapter, 'count', cnt)) from (
          select book, chapter, count(*)::int as cnt from (
            select book, chapter from reading_progress order by read_at desc limit 5000
          ) sample
          group by book, chapter
          order by cnt desc
          limit 10
        ) t
      ),
      '[]'::jsonb
    ),
    'topBooks', coalesce(
      (
        select jsonb_agg(jsonb_build_object('book', book, 'count', cnt)) from (
          select book, count(*)::int as cnt from (
            select book from reading_progress order by read_at desc limit 5000
          ) sample
          group by book
          order by cnt desc
          limit 10
        ) t
      ),
      '[]'::jsonb
    ),

    -- "Racha activa" = racha que sigue VIVA: bump_streak solo se ejecuta al
    -- volver a leer, así que quien abandona conserva su current_streak
    -- congelado para siempre (p. ej. usuarios de un solo día atascados en 1).
    -- Una racha está viva si leyendo hoy no se rompería: los días ya perdidos
    -- caben en la reserva de gracia (misma regla `missed <= grace` que
    -- bump_streak, con su mismo default de gracia).
    'activeStreakers', (
      select count(*) from streaks
      where current_streak > 0
        and current_date - last_active_date - 1 <= coalesce(grace_available, 1)
    ),
    'longestActive', (
      select coalesce(max(current_streak), 0) from streaks
      where current_streak > 0
        and current_date - last_active_date - 1 <= coalesce(grace_available, 1)
    ),
    'streakBuckets', (
      select jsonb_build_object(
        '1', count(*) filter (where current_streak = 1),
        '2-6', count(*) filter (where current_streak between 2 and 6),
        '7-13', count(*) filter (where current_streak between 7 and 13),
        '14-29', count(*) filter (where current_streak between 14 and 29),
        '30+', count(*) filter (where current_streak >= 30)
      )
      from streaks
      where current_streak > 0
        and current_date - last_active_date - 1 <= coalesce(grace_available, 1)
    ),
    -- En riesgo: no leyeron ayer (día local del admin) y sin día de gracia.
    'atRiskCount', (
      select count(*) from streaks s
      where s.current_streak > 0
        and s.last_active_date = local_today - 1
        and coalesce(s.grace_available, 0) <= 0
    ),
    'atRiskUsers', coalesce(
      (
        select jsonb_agg(jsonb_build_object('name', name, 'streak', streak)) from (
          select coalesce(p.display_name, 'Sin nombre') as name, s.current_streak as streak
          from streaks s
          left join profiles p on p.id = s.user_id
          where s.current_streak > 0
            and s.last_active_date = local_today - 1
            and coalesce(s.grace_available, 0) <= 0
          order by s.current_streak desc
          limit 8
        ) t
      ),
      '[]'::jsonb
    ),

    'topAchievements', coalesce(
      (
        select jsonb_agg(jsonb_build_object('id', achievement_id, 'count', cnt)) from (
          select achievement_id, count(*)::int as cnt
          from user_achievements
          group by achievement_id
          order by cnt desc
          limit 8
        ) t
      ),
      '[]'::jsonb
    ),
    'uniqueAchievers', (select count(distinct user_id) from user_achievements),
    'totalUnlocks', (select count(*) from user_achievements),

    'pushSubscribers', (select count(distinct user_id) from push_subscriptions),
    'notifiedToday', (
      select count(*) from push_subscriptions where last_notified_day = local_today
    ),
    'hourBuckets', (
      select jsonb_build_object(
        'Madrugada', count(*) filter (where reminder_hour < 6),
        'Mañana', count(*) filter (where reminder_hour >= 6 and reminder_hour < 12),
        'Tarde', count(*) filter (where reminder_hour >= 12 and reminder_hour < 19),
        'Noche', count(*) filter (where reminder_hour >= 19)
      )
      from push_subscriptions
    ),

    'notesCount', (select count(*) from notes),
    'highlightsCount', (select count(*) from highlights),
    'favoritesCount', (select count(*) from favorites),
    'devotionalFavCount', (select count(*) from favorite_devotionals),

    'apiCallsToday', (select count(*) from api_bible_usage_log where called_at >= today_start),
    'apiCallsWeek', (
      select count(*) from api_bible_usage_log where called_at >= now() - interval '7 days'
    ),
    'apiCallsByDay', coalesce(
      (
        select jsonb_object_agg(day, cnt) from (
          select to_char((called_at + tz)::date, 'YYYY-MM-DD') as day, count(*)::int as cnt
          from api_bible_usage_log
          where called_at >= now() - interval '14 days'
          group by 1
        ) t
      ),
      '{}'::jsonb
    ),
    'apiCallsByVersion', coalesce(
      (
        select jsonb_agg(jsonb_build_object('bibleId', bible_id, 'count', cnt)) from (
          select bible_id, count(*)::int as cnt
          from api_bible_usage_log
          where called_at >= now() - interval '14 days'
          group by bible_id
          order by cnt desc
        ) t
      ),
      '[]'::jsonb
    ),
    -- Agrupado también por bible_id: el mismo capítulo pedido en dos versiones
    -- son dos cobros distintos y deben verse como filas distintas (mostrarlos
    -- juntos hacía parecer que la caché cobró dos veces la misma versión).
    'apiTopResources', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'kind', kind, 'resource', resource, 'bibleId', bible_id, 'count', cnt
          )
        ) from (
          select kind, resource, bible_id, count(*)::int as cnt
          from api_bible_usage_log
          where called_at >= now() - interval '14 days'
          group by kind, resource, bible_id
          order by cnt desc
          limit 10
        ) t
      ),
      '[]'::jsonb
    )
  ) into result;

  return result;
end;
$$;

revoke execute on function public.admin_analytics_summary(integer) from public, anon;
grant execute on function public.admin_analytics_summary(integer) to authenticated;

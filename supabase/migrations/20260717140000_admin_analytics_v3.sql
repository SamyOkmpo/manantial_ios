-- admin_analytics v3: re-crea admin_analytics_summary y
-- admin_analytics_detail con los cambios de esta iteración (migración nueva
-- porque la 20260717130000 ya está aplicada y db push no re-ejecuta
-- migraciones aplicadas):
--
-- 1. "En riesgo hoy" generalizado: toda racha viva cuyo margen se agota hoy
--    (los días ya perdidos igualan su gracia disponible), no solo el caso
--    "leyó ayer y sin gracia" — leyó hace 2 días con 1 gracia también está en
--    su último día. Mismo criterio en summary y en el detalle 'at_risk'.
-- 2. Tendencias de lectura con ventana: topChapters7d/30d y topBooks7d/30d
--    junto al top histórico (que apenas se mueve porque releer no suma).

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
    -- Tendencias con ventana: el top histórico apenas se mueve (una fila por
    -- usuario+capítulo, releer no suma), así que estas versiones a 7/30 días
    -- muestran qué se está leyendo AHORA. Nota: read_at es la última lectura
    -- de ese capítulo, así que releer sí lo trae a la ventana — para una
    -- tendencia es lo deseable.
    'topChapters7d', coalesce(
      (
        select jsonb_agg(jsonb_build_object('book', book, 'chapter', chapter, 'count', cnt)) from (
          select book, chapter, count(*)::int as cnt
          from reading_progress
          where read_at >= now() - interval '7 days'
          group by book, chapter
          order by cnt desc
          limit 10
        ) t
      ),
      '[]'::jsonb
    ),
    'topBooks7d', coalesce(
      (
        select jsonb_agg(jsonb_build_object('book', book, 'count', cnt)) from (
          select book, count(*)::int as cnt
          from reading_progress
          where read_at >= now() - interval '7 days'
          group by book
          order by cnt desc
          limit 10
        ) t
      ),
      '[]'::jsonb
    ),
    'topChapters30d', coalesce(
      (
        select jsonb_agg(jsonb_build_object('book', book, 'chapter', chapter, 'count', cnt)) from (
          select book, chapter, count(*)::int as cnt
          from reading_progress
          where read_at >= now() - interval '30 days'
          group by book, chapter
          order by cnt desc
          limit 10
        ) t
      ),
      '[]'::jsonb
    ),
    'topBooks30d', coalesce(
      (
        select jsonb_agg(jsonb_build_object('book', book, 'count', cnt)) from (
          select book, count(*)::int as cnt
          from reading_progress
          where read_at >= now() - interval '30 days'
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
    -- Quién está detrás de las rachas vivas más largas (mismo criterio de
    -- vida que arriba). El panel es solo-admin y la lista viaja acotada a 8
    -- filas, así que poner nombre a los datos no cuesta nada.
    'topStreaks', coalesce(
      (
        select jsonb_agg(jsonb_build_object('name', name, 'streak', streak)) from (
          select coalesce(p.display_name, 'Sin nombre') as name, s.current_streak as streak
          from streaks s
          left join profiles p on p.id = s.user_id
          where s.current_streak > 0
            and current_date - s.last_active_date - 1 <= coalesce(s.grace_available, 1)
          order by s.current_streak desc
          limit 8
        ) t
      ),
      '[]'::jsonb
    ),
    -- En riesgo HOY = racha viva cuyo margen se agota: si hoy no leen, mañana
    -- los días perdidos ya no caben en la gracia y la racha se rompe. Cubre
    -- tanto "leyó ayer y sin gracia" como "leyó hace 2 días con 1 gracia" —
    -- la fórmula del caso especial (ayer + gracia 0) dejaba fuera el segundo.
    'atRiskCount', (
      select count(*) from streaks s
      where s.current_streak > 0
        and current_date - s.last_active_date - 1 <= coalesce(s.grace_available, 1)
        and current_date - s.last_active_date > coalesce(s.grace_available, 1)
    ),
    'atRiskUsers', coalesce(
      (
        select jsonb_agg(jsonb_build_object('name', name, 'streak', streak)) from (
          select coalesce(p.display_name, 'Sin nombre') as name, s.current_streak as streak
          from streaks s
          left join profiles p on p.id = s.user_id
          where s.current_streak > 0
            and current_date - s.last_active_date - 1 <= coalesce(s.grace_available, 1)
            and current_date - s.last_active_date > coalesce(s.grace_available, 1)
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

-- ── Drill-down por métrica ───────────────────────────────────────────────────
-- Devuelve [{name, value}] (texto ya formateado, máx. 100 filas) para la
-- métrica pedida. Solo admin; cada apertura del detalle cuesta una llamada
-- pequeña en vez de engordar el summary con listas que casi nunca se miran.

create or replace function public.admin_analytics_detail(
  p_metric text,
  p_tz_offset_min integer default 0
)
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
  today_start := local_today::timestamp - tz;

  if p_metric = 'new_users_month' then
    select jsonb_agg(jsonb_build_object('name', name, 'value', value)) into result from (
      select coalesce(p.display_name, 'Sin nombre') as name,
             to_char((p.created_at + tz)::date, 'DD/MM') as value
      from profiles p
      where p.created_at >= now() - interval '30 days'
      order by p.created_at desc
      limit 100
    ) t;

  elsif p_metric = 'readers_today' then
    select jsonb_agg(jsonb_build_object('name', name, 'value', value)) into result from (
      select coalesce(p.display_name, 'Sin nombre') as name,
             count(*) || ' cap.' as value
      from reading_progress r
      left join profiles p on p.id = r.user_id
      where r.read_at >= today_start
      group by p.display_name, r.user_id
      order by count(*) desc
      limit 100
    ) t;

  elsif p_metric = 'readers_week' then
    select jsonb_agg(jsonb_build_object('name', name, 'value', value)) into result from (
      select coalesce(p.display_name, 'Sin nombre') as name,
             count(*) || ' cap.' as value
      from reading_progress r
      left join profiles p on p.id = r.user_id
      where r.read_at >= now() - interval '7 days'
      group by p.display_name, r.user_id
      order by count(*) desc
      limit 100
    ) t;

  elsif p_metric = 'active_streaks' then
    select jsonb_agg(jsonb_build_object('name', name, 'value', value)) into result from (
      select coalesce(p.display_name, 'Sin nombre') as name,
             s.current_streak || ' días' as value
      from streaks s
      left join profiles p on p.id = s.user_id
      where s.current_streak > 0
        and current_date - s.last_active_date - 1 <= coalesce(s.grace_available, 1)
      order by s.current_streak desc
      limit 100
    ) t;

  elsif p_metric = 'at_risk' then
    -- Mismo criterio que el summary: racha viva cuyo margen (gracia) se agota
    -- hoy — si no leen hoy, mañana se rompe.
    select jsonb_agg(jsonb_build_object('name', name, 'value', value)) into result from (
      select coalesce(p.display_name, 'Sin nombre') as name,
             s.current_streak || ' días' as value
      from streaks s
      left join profiles p on p.id = s.user_id
      where s.current_streak > 0
        and current_date - s.last_active_date - 1 <= coalesce(s.grace_available, 1)
        and current_date - s.last_active_date > coalesce(s.grace_available, 1)
      order by s.current_streak desc
      limit 100
    ) t;

  elsif p_metric = 'achievers' then
    select jsonb_agg(jsonb_build_object('name', name, 'value', value)) into result from (
      select coalesce(p.display_name, 'Sin nombre') as name,
             count(*) || ' logros' as value
      from user_achievements ua
      left join profiles p on p.id = ua.user_id
      group by p.display_name, ua.user_id
      order by count(*) desc
      limit 100
    ) t;

  elsif p_metric = 'push_subscribers' then
    select jsonb_agg(jsonb_build_object('name', name, 'value', value)) into result from (
      select coalesce(p.display_name, 'Sin nombre') as name,
             min(ps.reminder_hour) || ':00' as value
      from push_subscriptions ps
      left join profiles p on p.id = ps.user_id
      group by p.display_name, ps.user_id
      order by min(ps.reminder_hour)
      limit 100
    ) t;

  elsif p_metric = 'notified_today' then
    select jsonb_agg(jsonb_build_object('name', name, 'value', value)) into result from (
      select coalesce(p.display_name, 'Sin nombre') as name,
             min(ps.reminder_hour) || ':00' as value
      from push_subscriptions ps
      left join profiles p on p.id = ps.user_id
      where ps.last_notified_day = local_today
      group by p.display_name, ps.user_id
      order by min(ps.reminder_hour)
      limit 100
    ) t;

  elsif p_metric = 'notes' then
    select jsonb_agg(jsonb_build_object('name', name, 'value', value)) into result from (
      select coalesce(p.display_name, 'Sin nombre') as name, count(*) || '' as value
      from notes n
      left join profiles p on p.id = n.user_id
      group by p.display_name, n.user_id
      order by count(*) desc
      limit 100
    ) t;

  elsif p_metric = 'highlights' then
    select jsonb_agg(jsonb_build_object('name', name, 'value', value)) into result from (
      select coalesce(p.display_name, 'Sin nombre') as name, count(*) || '' as value
      from highlights h
      left join profiles p on p.id = h.user_id
      group by p.display_name, h.user_id
      order by count(*) desc
      limit 100
    ) t;

  elsif p_metric = 'favorites' then
    select jsonb_agg(jsonb_build_object('name', name, 'value', value)) into result from (
      select coalesce(p.display_name, 'Sin nombre') as name, count(*) || '' as value
      from favorites f
      left join profiles p on p.id = f.user_id
      group by p.display_name, f.user_id
      order by count(*) desc
      limit 100
    ) t;

  elsif p_metric = 'devotional_favs' then
    select jsonb_agg(jsonb_build_object('name', name, 'value', value)) into result from (
      select coalesce(p.display_name, 'Sin nombre') as name, count(*) || '' as value
      from favorite_devotionals fd
      left join profiles p on p.id = fd.user_id
      group by p.display_name, fd.user_id
      order by count(*) desc
      limit 100
    ) t;

  else
    raise exception 'métrica desconocida: %', p_metric;
  end if;

  return coalesce(result, '[]'::jsonb);
end;
$$;

revoke execute on function public.admin_analytics_detail(text, integer) from public, anon;
grant execute on function public.admin_analytics_detail(text, integer) to authenticated;

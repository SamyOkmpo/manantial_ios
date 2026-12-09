-- Dos arreglos del panel de admin (Analytics):
--
-- 1. "Notificados hoy": el número de la tarjeta contaba FILAS de
--    push_subscriptions (una por dispositivo), así que un usuario con dos
--    dispositivos salía como 2; pero el detalle agrupa por usuario y mostraba
--    1 (una persona). Se cuentan usuarios distintos para que tarjeta y lista
--    coincidan: "Notificados hoy" = personas notificadas hoy, no dispositivos.
--
-- 2. Nueva RPC admin_api_calls_list(day): la lista de TODAS las llamadas reales
--    a API.Bible de un día, en orden de llamada (cronológico), con hora, tipo,
--    versión y recurso (capítulo USFM / búsqueda / idioma). Sustituye el
--    histograma por horas al tocar "Llamadas hoy".
--
-- Todo es create or replace / if exists → idempotente (ver CLAUDE.md: una
-- migración aplicada no se re-ejecuta al editarla; los cambios van siempre en
-- una migración nueva).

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
  -- Día del mes en que api.bible reinicia el cupo (plan Starter → día 20).
  -- Si el plan cambia su fecha de corte, este es el único valor a tocar.
  billing_day constant integer := 20;
  cycle_start_date date;
  cycle_start_ts timestamptz;
  reset_date date;
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  local_today := (now() + tz)::date;
  today_start := local_today::timestamp - tz; -- medianoche local como instante

  -- Inicio del ciclo de facturación en curso: el último día-20. Si hoy ya es
  -- 20 o más, es el 20 de este mes; si no, el 20 del mes pasado.
  cycle_start_date := case
    when extract(day from local_today) >= billing_day
      then make_date(extract(year from local_today)::int, extract(month from local_today)::int, billing_day)
    else (make_date(extract(year from local_today)::int, extract(month from local_today)::int, billing_day)
          - interval '1 month')::date
  end;
  cycle_start_ts := cycle_start_date::timestamp - tz; -- medianoche local del corte
  reset_date := (cycle_start_date + interval '1 month')::date;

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
    -- Personas notificadas hoy (usuarios distintos), NO filas de suscripción:
    -- un usuario con dos dispositivos es una sola persona notificada. Así la
    -- tarjeta coincide con la lista del detalle (que ya agrupa por usuario).
    'notifiedToday', (
      select count(distinct user_id) from push_subscriptions where last_notified_day = local_today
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
    -- Cupo del ciclo de facturación en curso (desde el último día-20 local),
    -- que es como api.bible cuenta el "Monthly API Calls" del plan.
    'apiCallsMonth', (select count(*) from api_bible_usage_log where called_at >= cycle_start_ts),
    'apiBillingResetsOn', to_char(reset_date, 'YYYY-MM-DD'),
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
    -- Orden: primero por gasto (cnt), y a igualdad —lo normal, porque un
    -- capítulo solo cuesta 1 llamada por ventana de caché de 14 días— por
    -- llamada MÁS RECIENTE. Así lo que se consumió hoy sube arriba en vez de
    -- perder contra un desempate alfabético (que escondía "PSA" bajo los "1CO").
    -- Sigue siendo determinista (no baila entre refrescos): solo reordena
    -- cuando entra una llamada nueva, que es justo cuando debe reordenar.
    'apiTopResources', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'kind', kind, 'resource', resource, 'bibleId', bible_id, 'count', cnt
          )
        ) from (
          select kind, resource, bible_id, count(*)::int as cnt, max(called_at) as last_call
          from api_bible_usage_log
          where called_at >= now() - interval '14 days'
          group by kind, resource, bible_id
          order by cnt desc, last_call desc, kind, resource, bible_id
          limit 10
        ) t
      ),
      '[]'::jsonb
    ),

    -- Inventario de la caché (api_bible_chapters), que NO es lo mismo que el
    -- gasto: "más consumen" es el top-10 de llamadas reales de 14 días; esto es
    -- TODO lo que está precacheado ahora (un capítulo cacheado hace 20 días
    -- sigue aquí aunque su llamada ya salió de la ventana de gasto). Fresca =
    -- < 14 días (se sirve sin refrescar); el resto está pendiente de refresco
    -- (se refresca al leerlo de nuevo) y caduca a los 30. La lista completa,
    -- capítulo a capítulo, se pide aparte con admin_api_cache_list.
    'apiCacheTotal', (select count(*) from api_bible_chapters),
    'apiCacheFresh', (
      select count(*) from api_bible_chapters where fetched_at >= now() - interval '14 days'
    ),
    'apiCacheByVersion', coalesce(
      (
        select jsonb_agg(jsonb_build_object('bibleId', bible_id, 'count', cnt)) from (
          select bible_id, count(*)::int as cnt
          from api_bible_chapters
          group by bible_id
          order by cnt desc, bible_id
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

-- Lista de llamadas reales a API.Bible de un día, en orden de llamada
-- (cronológico ascendente): cada fila trae su hora local (para no depender del
-- huso del servidor la hora se calcula con el offset del cliente y viaja ya
-- formateada como HH24:MI), el tipo (chapter/search/list), el bible_id y el
-- recurso crudo (capítulo USFM / consulta de búsqueda / idioma). El cliente
-- pone nombre bonito al libro y a la versión. Acotada a 1000 filas: más que de
-- sobra para un día (el cupo mensual del plan es de unos pocos miles).
create or replace function public.admin_api_calls_list(
  p_day date,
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
  day_start timestamptz := p_day::timestamp - tz;        -- medianoche local del día
  day_end timestamptz := (p_day + 1)::timestamp - tz;    -- medianoche del día siguiente
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'time', to_char(called_at + tz, 'HH24:MI'),
      'kind', kind,
      'bibleId', bible_id,
      'resource', resource
    )
    order by called_at
  )
  into result
  from (
    select called_at, kind, bible_id, resource
    from api_bible_usage_log
    where called_at >= day_start and called_at < day_end
    order by called_at
    limit 1000
  ) t;

  return coalesce(result, '[]'::jsonb);
end;
$$;

revoke execute on function public.admin_api_calls_list(date, integer) from public, anon;
grant execute on function public.admin_api_calls_list(date, integer) to authenticated;

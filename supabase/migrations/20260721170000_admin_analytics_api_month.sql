-- admin_analytics: gasto de API.Bible por ciclo de facturación mensual + drill
-- por horas. Migración nueva (db push no re-ejecuta las ya aplicadas, así que
-- admin_analytics_summary se re-crea completa aquí con estos cambios sobre v3):
--
-- 1. Ciclo de facturación mensual: el plan de api.bible NO se reinicia el día 1
--    sino el día 20 de cada mes (ver "Resets on 8/20/2026" en el dashboard).
--    Se añade `apiCallsMonth` (llamadas del ciclo en curso) y `apiBillingResetsOn`
--    (fecha del próximo reinicio) para reflejar el cupo real como lo cuenta el
--    proveedor, en vez de una ventana de 7 días.
-- 2. `apiTopResources` con orden estable: al desempatar por (kind, resource) la
--    lista deja de bailar entre refrescos cuando muchos recursos empatan a 1.
-- 3. Nueva RPC `admin_api_usage_by_hour(day)`: 24 franjas horarias de un día
--    local concreto, para el drill-down al tocar una barra del gráfico diario
--    (como el dashboard de api.bible).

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

-- ── Inventario completo de la caché de capítulos ─────────────────────────────
-- Lista TODO lo precacheado en api_bible_chapters (bajo demanda, al tocar "ver
-- todos"), con la antigüedad en días de cada entrada para saber cuándo se
-- refresca (14d) / caduca (30d). Solo admin. El nombre bonito del capítulo y la
-- etiqueta de versión se arman en el cliente (usfmChapterLabel + catálogo),
-- misma fuente que el resto del panel.
create or replace function public.admin_api_cache_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'bibleId', bible_id,
      'chapterId', chapter_id,
      'ageDays', floor(extract(epoch from (now() - fetched_at)) / 86400)::int
    )
    order by fetched_at desc
  )
  into result
  from (
    select bible_id, chapter_id, fetched_at
    from api_bible_chapters
    order by fetched_at desc
    limit 2000
  ) t;

  return coalesce(result, '[]'::jsonb);
end;
$$;

revoke execute on function public.admin_api_cache_list() from public, anon;
grant execute on function public.admin_api_cache_list() to authenticated;

-- ── Gasto de API.Bible por horas de un día ───────────────────────────────────
-- Drill-down al tocar una barra del gráfico diario: 24 franjas (0..23) del día
-- local pedido, incluyendo las horas en cero. Solo admin. Se pide bajo demanda,
-- igual que admin_analytics_detail.
create or replace function public.admin_api_usage_by_hour(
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

  select jsonb_agg(jsonb_build_object('hour', h, 'count', coalesce(c.cnt, 0)) order by h)
  into result
  from generate_series(0, 23) as h
  left join (
    select extract(hour from (called_at + tz))::int as hh, count(*)::int as cnt
    from api_bible_usage_log
    where called_at >= day_start and called_at < day_end
    group by 1
  ) c on c.hh = h;

  return coalesce(result, '[]'::jsonb);
end;
$$;

revoke execute on function public.admin_api_usage_by_hour(date, integer) from public, anon;
grant execute on function public.admin_api_usage_by_hour(date, integer) to authenticated;

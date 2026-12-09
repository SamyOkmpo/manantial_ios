-- Calendario y racha con la MISMA fuente, y fusión de invitado con chapter_reads.
--
-- 1. bump_streak inserta el día en reading_days dentro de la propia función
--    (antes era una segunda petición best-effort desde registerDailyActivity,
--    sin comprobar errores: si se perdía, la racha seguía pero el calendario
--    mostraba el día vacío).
-- 2. claim_anonymous_user_data también traspasa chapter_reads
--    (20260926120000) al convertir un invitado en cuenta real.
--
-- Idempotente: create or replace con las mismas firmas; los cuerpos son los
-- de 20260713100000 y 20260808120000 con solo esos añadidos.

create or replace function public.bump_streak(p_day date default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.streaks%rowtype;
  uid uuid := auth.uid();
  today date;
  new_streak integer;
  new_grace integer;
  grace_cap integer;
  missed integer;
  grace_consumed boolean := false;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  -- Clamp the client-supplied day to within ±1 of server current_date so users
  -- in any timezone can record their local "today" but cannot forge arbitrary
  -- past or future dates to inflate their streak.
  if p_day is null then
    today := current_date;
  elsif p_day between current_date - 1 and current_date + 1 then
    today := p_day;
  else
    today := current_date;
  end if;

  -- Calendario de lectura: el mismo día que cuenta la racha queda en
  -- reading_days AQUÍ, en la misma transacción. Antes lo insertaba
  -- registerDailyActivity en una segunda petición sin comprobar el error: si
  -- esa petición se perdía (la PWA se suspende justo al terminar el capítulo,
  -- red que cae), la racha contaba el día y el calendario lo dejaba vacío.
  insert into public.reading_days (user_id, day)
  values (uid, today)
  on conflict do nothing;

  select * into s from public.streaks where user_id = uid;

  if not found then
    insert into public.streaks (user_id, current_streak, longest_streak, last_active_date)
    values (uid, 1, 1, today)
    returning * into s;
    return jsonb_build_object(
      'day_completed', true,
      'grace_consumed', false,
      'current_streak', s.current_streak,
      'longest_streak', s.longest_streak,
      'last_active_date', s.last_active_date,
      'grace_available', s.grace_available
    );
  end if;

  -- Already counted: same day, or a "future" day recorded from an
  -- ahead-of-server timezone (never walk last_active_date backwards).
  if s.last_active_date >= today then
    return jsonb_build_object(
      'day_completed', false,
      'grace_consumed', false,
      'current_streak', s.current_streak,
      'longest_streak', s.longest_streak,
      'last_active_date', s.last_active_date,
      'grace_available', s.grace_available
    );
  end if;

  new_grace := coalesce(s.grace_available, 1);
  missed := today - s.last_active_date - 1;

  if missed = 0 then
    new_streak := s.current_streak + 1;
  elsif missed <= new_grace then
    -- Every missed day consumes one grace day from the reserve: the streak
    -- survives, but the missed days themselves don't count (+1, not +1+missed).
    new_streak := s.current_streak + 1;
    new_grace := new_grace - missed;
    grace_consumed := true;
  else
    new_streak := 1;
  end if;

  -- Every full week of streak adds one grace day to the reserve, capped at 2
  -- for 30+ day streaks (1 below that). Never reduces an already-earned
  -- reserve (e.g. 2 in reserve carried into a sub-30 streak).
  grace_cap := case when new_streak >= 30 then 2 else 1 end;
  if new_streak % 7 = 0 then
    new_grace := greatest(new_grace, least(new_grace + 1, grace_cap));
  end if;

  update public.streaks
    set current_streak = new_streak,
        longest_streak = greatest(s.longest_streak, new_streak),
        last_active_date = today,
        grace_available = new_grace,
        grace_used_on = case when grace_consumed then today - 1 else s.grace_used_on end,
        updated_at = now()
    where user_id = uid
    returning * into s;

  return jsonb_build_object(
    'day_completed', true,
    'grace_consumed', grace_consumed,
    'current_streak', s.current_streak,
    'longest_streak', s.longest_streak,
    'last_active_date', s.last_active_date,
    'grace_available', s.grace_available
  );
end;
$$;

-- create or replace conserva los permisos, pero se reafirman por si la función
-- se hubiera recreado manualmente alguna vez.
revoke all on function public.bump_streak(date) from public, anon;
grant execute on function public.bump_streak(date) to authenticated;

create or replace function public.claim_anonymous_user_data(p_from uuid, p_to uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  from_is_anon boolean;
begin
  if p_from is null or p_to is null or p_from = p_to then
    return jsonb_build_object('merged', false, 'reason', 'invalid-args');
  end if;

  -- SEGURIDAD CRÍTICA: sólo se puede reclamar (y borrar) una cuenta ANÓNIMA.
  select u.is_anonymous into from_is_anon from auth.users u where u.id = p_from;
  if from_is_anon is distinct from true then
    return jsonb_build_object('merged', false, 'reason', 'source-not-anonymous');
  end if;

  if not exists (select 1 from auth.users where id = p_to) then
    return jsonb_build_object('merged', false, 'reason', 'target-missing');
  end if;

  -- ── STREAKS: combinar. La cadena viva la manda la fecha de última lectura ──
  insert into public.streaks as t (
    user_id, current_streak, longest_streak, last_active_date, grace_available, grace_used_on, updated_at
  )
  select p_to, s.current_streak, s.longest_streak, s.last_active_date, s.grace_available, s.grace_used_on, now()
  from public.streaks s where s.user_id = p_from
  on conflict (user_id) do update set
    current_streak = case
      when excluded.last_active_date is not null
       and (t.last_active_date is null or excluded.last_active_date >= t.last_active_date)
      then excluded.current_streak
      else t.current_streak
    end,
    last_active_date = greatest(t.last_active_date, excluded.last_active_date),
    longest_streak = greatest(t.longest_streak, excluded.longest_streak),
    grace_available = greatest(coalesce(t.grace_available, 0), coalesce(excluded.grace_available, 0)),
    updated_at = now();

  -- ── reading_days: días de lectura que el destino no tenga ──
  insert into public.reading_days (user_id, day)
  select p_to, d.day from public.reading_days d where d.user_id = p_from
  on conflict (user_id, day) do nothing;

  -- ── reading_progress: conservar el read_at más antiguo por capítulo ──
  insert into public.reading_progress as t (user_id, book, chapter, read_at)
  select p_to, r.book, r.chapter, r.read_at from public.reading_progress r where r.user_id = p_from
  on conflict (user_id, book, chapter) do update set read_at = least(t.read_at, excluded.read_at);

  -- ── chapter_reads: registro de lecturas (una por capítulo y día) ──
  insert into public.chapter_reads (user_id, book, chapter, day, read_at)
  select p_to, cr.book, cr.chapter, cr.day, cr.read_at
  from public.chapter_reads cr where cr.user_id = p_from
  on conflict do nothing;

  -- ── user_achievements: logros que el destino no tenga ──
  insert into public.user_achievements (user_id, achievement_id, unlocked_at)
  select p_to, a.achievement_id, a.unlocked_at from public.user_achievements a where a.user_id = p_from
  on conflict (user_id, achievement_id) do nothing;

  -- ── favorites ──
  insert into public.favorites (user_id, book, chapter, verse, reference, text_snapshot, created_at)
  select p_to, f.book, f.chapter, f.verse, f.reference, f.text_snapshot, f.created_at
  from public.favorites f where f.user_id = p_from
  on conflict (user_id, book, chapter, verse) do nothing;

  -- ── highlights ──
  insert into public.highlights (user_id, book, chapter, verse, color, created_at)
  select p_to, h.book, h.chapter, h.verse, h.color, h.created_at
  from public.highlights h where h.user_id = p_from
  on conflict (user_id, book, chapter, verse) do nothing;

  -- ── notes: sin restricción única → reasignar todas al destino ──
  update public.notes set user_id = p_to where user_id = p_from;

  -- ── custom_highlight_colors: sin única; evitar duplicar el mismo hex ──
  insert into public.custom_highlight_colors (user_id, hex, created_at)
  select p_to, c.hex, c.created_at
  from public.custom_highlight_colors c
  where c.user_id = p_from
    and not exists (
      select 1 from public.custom_highlight_colors t
      where t.user_id = p_to and t.hex = c.hex
    );

  -- ── reading_position: una fila por usuario; quedarse con la más reciente ──
  insert into public.reading_position as t (user_id, book, chapter, updated_at)
  select p_to, rp.book, rp.chapter, rp.updated_at from public.reading_position rp where rp.user_id = p_from
  on conflict (user_id) do update set
    book = case when excluded.updated_at > t.updated_at then excluded.book else t.book end,
    chapter = case when excluded.updated_at > t.updated_at then excluded.chapter else t.chapter end,
    updated_at = greatest(t.updated_at, excluded.updated_at);

  -- Borrar la cuenta de invitado ya vaciada (la cascada limpia lo que quede).
  -- El guard is_anonymous es redundante con la comprobación de arriba, pero se
  -- repite aquí para que NUNCA se pueda borrar una cuenta real. Se hace en un
  -- sub-bloque con captura de excepción: la fusión (lo importante) ya está hecha
  -- y no debe deshacerse si el borrado fallara; el invitado abandonado lo barre
  -- igualmente el cron cleanup_anonymous_users.
  begin
    delete from auth.users where id = p_from and is_anonymous is true;
  exception when others then
    null;
  end;

  return jsonb_build_object('merged', true, 'from', p_from, 'to', p_to);
end;
$$;

-- Sólo service_role (la server function con clave de servicio) puede ejecutarla.
revoke all on function public.claim_anonymous_user_data(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_anonymous_user_data(uuid, uuid) to service_role;

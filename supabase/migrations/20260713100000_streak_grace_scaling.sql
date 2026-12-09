-- Gracia escalable para la racha:
-- 1. La reserva de días de gracia ahora acumula hasta 2 cuando la racha es de
--    30+ días (1 como hasta ahora por debajo). Cada semana completa de racha
--    añade +1 a la reserva (sin pasarse del tope, y sin quitar nunca lo ya
--    ganado).
-- 2. El puente de días perdidos se generaliza: N días seguidos sin leer se
--    cubren si hay N gracias en reserva (antes solo se cubría exactamente 1).
--    Los días cubiertos no suman a la racha — solo la mantienen viva.
-- 3. Si last_active_date quedó en el futuro (el cliente registró "mañana" por
--    huso horario adelantado), se trata como día ya contado en vez de romper
--    la racha.
--
-- Idempotente: create or replace con la misma firma (p_day date → jsonb).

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

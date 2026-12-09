-- Recupera la racha de 139 días del dueño de la app (se rompió el 31 oct.–1 nov.
-- de 2026, antes de que existiera la recuperación de rachas): la racha actual
-- pasa a ser 139 + los días leídos desde entonces, y los días del hueco quedan
-- como «recuperados» (punteados) en el calendario.
--
-- Se identifica por el hash md5 del correo para no dejarlo en el repositorio.
-- De un solo uso e idempotente: solo actúa mientras la racha actual sea menor
-- que 139 y el récord sea 139 exactos.

do $$
declare
  uid uuid;
  s public.streaks%rowtype;
  run_start date;
  prev_last date;
begin
  select id into uid from auth.users where md5(lower(email)) = 'cb5cddbc6aab7aa7666a29a17e19898b';
  if uid is null then
    return;
  end if;

  select * into s from public.streaks where user_id = uid;
  if not found or s.longest_streak <> 139 or s.current_streak >= 139
     or s.last_active_date is null or s.last_active_date < current_date - 1 then
    return;
  end if;

  run_start := s.last_active_date - s.current_streak + 1;
  select max(day) into prev_last from public.reading_days
   where user_id = uid and day < run_start;
  if prev_last is null or run_start - prev_last - 1 > 7 then
    return;
  end if;

  insert into public.streak_grace_days (user_id, day, kind)
  select uid, g.x::date, 'repair'
  from generate_series(prev_last + 1, run_start - 1, interval '1 day') g(x)
  on conflict do nothing;

  update public.streaks
     set current_streak = 139 + s.current_streak,
         longest_streak = greatest(s.longest_streak, 139 + s.current_streak),
         broken_streak = null, broken_on = null, broken_last = null,
         updated_at = now()
   where user_id = uid;
end
$$;

-- Replace bump_streak with a version that uses auth.uid() and constrains
-- the client-supplied day to ±1 of the server's current_date (timezone tolerance).
-- Also drop the old overloads and revoke execute from anon.

DROP FUNCTION IF EXISTS public.bump_streak(uuid);
DROP FUNCTION IF EXISTS public.bump_streak(uuid, date);

CREATE OR REPLACE FUNCTION public.bump_streak(p_day date DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
declare
  s public.streaks%rowtype;
  uid uuid := auth.uid();
  today date;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  -- Clamp the client-supplied day to within ±1 of server current_date
  -- so users in any timezone can record their local "today" but cannot
  -- forge arbitrary past or future dates to inflate their streak.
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
    values (uid, 1, 1, today);
    return;
  end if;

  if s.last_active_date = today then
    return;
  elsif s.last_active_date = today - 1 then
    update public.streaks
      set current_streak = s.current_streak + 1,
          longest_streak = greatest(s.longest_streak, s.current_streak + 1),
          last_active_date = today,
          updated_at = now()
      where user_id = uid;
  else
    update public.streaks
      set current_streak = 1,
          longest_streak = greatest(s.longest_streak, 1),
          last_active_date = today,
          updated_at = now()
      where user_id = uid;
  end if;
end;
$$;

-- Lock down EXECUTE: only signed-in users may bump their own streak.
REVOKE ALL ON FUNCTION public.bump_streak(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bump_streak(date) TO authenticated;
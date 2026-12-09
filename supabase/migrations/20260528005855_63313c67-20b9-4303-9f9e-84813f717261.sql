
CREATE OR REPLACE FUNCTION public.bump_streak(p_user uuid, p_day date DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  s public.streaks%rowtype;
  today date := coalesce(p_day, current_date);
begin
  select * into s from public.streaks where user_id = p_user;
  if not found then
    insert into public.streaks (user_id, current_streak, longest_streak, last_active_date)
    values (p_user, 1, 1, today);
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
      where user_id = p_user;
  else
    update public.streaks
      set current_streak = 1,
          longest_streak = greatest(s.longest_streak, 1),
          last_active_date = today,
          updated_at = now()
      where user_id = p_user;
  end if;
end;
$function$;

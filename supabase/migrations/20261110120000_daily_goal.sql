-- Meta diaria (nov. 2026): cuántos capítulos quiere leer cada día (1–3).
-- NO cambia la racha (con un capítulo sigue contando): solo marca el día como
-- «meta cumplida» y la meta semanal (5 de 7) cuenta los días que la cumplen.
-- `daily_goal_since`: la meta nueva vale desde el día en que se elige; los
-- días anteriores se miden con la meta de 1 (subirla no rompe semanas pasadas).
-- Idempotente.

alter table public.streaks
  add column if not exists daily_goal smallint not null default 1,
  add column if not exists daily_goal_since date;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'streaks_daily_goal_check'
  ) then
    alter table public.streaks
      add constraint streaks_daily_goal_check check (daily_goal between 1 and 3);
  end if;
end $$;

-- Los clientes no escriben en streaks (sin políticas insert/update): va por aquí.
create or replace function public.set_daily_goal(p_goal smallint, p_today date default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  today date;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_goal is null or p_goal < 1 or p_goal > 3 then
    raise exception 'invalid goal';
  end if;
  if p_today is not null and p_today between current_date - 1 and current_date + 1 then
    today := p_today;
  else
    today := current_date;
  end if;

  insert into public.streaks (user_id, daily_goal, daily_goal_since)
  values (uid, p_goal, today)
  on conflict (user_id) do update
    set daily_goal = excluded.daily_goal,
        daily_goal_since = excluded.daily_goal_since,
        updated_at = now();

  return jsonb_build_object('daily_goal', p_goal, 'since', today);
end;
$$;

revoke all on function public.set_daily_goal(smallint, date) from public, anon;
grant execute on function public.set_daily_goal(smallint, date) to authenticated;

-- Capítulos distintos leídos por día (del propio usuario), agregados en la
-- base para no bajar filas crudas. Máximo ~400 días.
create or replace function public.get_chapter_day_counts(p_since date)
returns table (day date, n integer)
language sql
stable
security invoker
set search_path = public
as $$
  select cr.day, count(*)::int
  from public.chapter_reads cr
  where cr.user_id = auth.uid()
    and cr.day >= greatest(p_since, current_date - 400)
  group by cr.day
  order by cr.day;
$$;

revoke all on function public.get_chapter_day_counts(date) from public, anon;
grant execute on function public.get_chapter_day_counts(date) to authenticated;

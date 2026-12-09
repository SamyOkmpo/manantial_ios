-- Bible streak experience overhaul:
-- 1. user_achievements: unlocked achievements persisted server-side, replacing
--    localStorage-only tracking (fixes multi-device sync and phantom
--    re-celebrations after clearing browser storage).
-- 2. streaks gains a "día de gracia": one reserve day that bridges a single
--    missed day so the streak survives. It is restored on every full week of
--    streak (max 1 in reserve).
-- 3. bump_streak now returns the resulting state as jsonb so the client can
--    celebrate at the exact moment a day is completed (day_completed) or a
--    grace day was consumed (grace_consumed).

create table if not exists public.user_achievements (
  user_id uuid not null references auth.users (id) on delete cascade,
  achievement_id text not null,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, achievement_id)
);

alter table public.user_achievements enable row level security;

-- drop-if-exists first: this migration may already have been applied manually
-- via the SQL Editor, and the CI runner (supabase db push) must be able to
-- re-apply it without tripping on 42710 "policy already exists".
drop policy if exists "Users can view their own achievements" on public.user_achievements;
create policy "Users can view their own achievements"
  on public.user_achievements for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own achievements" on public.user_achievements;
create policy "Users can insert their own achievements"
  on public.user_achievements for insert
  with check (auth.uid() = user_id);

-- Grace day state
alter table public.streaks
  add column if not exists grace_available integer not null default 1;
alter table public.streaks
  add column if not exists grace_used_on date;

-- Return type changes from void to jsonb, so the old function must be dropped.
drop function if exists public.bump_streak(date);

create function public.bump_streak(p_day date default null)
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

  if s.last_active_date = today then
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

  if s.last_active_date = today - 1 then
    new_streak := s.current_streak + 1;
  elsif s.last_active_date = today - 2 and coalesce(s.grace_available, 0) > 0 then
    -- Exactly one day missed with a grace day in reserve: the streak survives.
    -- The missed day itself doesn't count, so this is +1, not +2.
    new_streak := s.current_streak + 1;
    new_grace := new_grace - 1;
    grace_consumed := true;
  else
    new_streak := 1;
  end if;

  -- Every full week of streak restores the grace day (max 1 in reserve).
  if new_streak % 7 = 0 then
    new_grace := greatest(new_grace, 1);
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

-- Lock down EXECUTE: only signed-in users may bump their own streak.
revoke all on function public.bump_streak(date) from public, anon;
grant execute on function public.bump_streak(date) to authenticated;

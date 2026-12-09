-- Web Push subscriptions for the daily reminder notification
-- (versículo del día + aviso de racha en riesgo).
--
-- One row per browser/device push endpoint. The user picks a local hour for
-- the reminder; tz_offset_min (minutes east of UTC at subscribe time) lets the
-- hourly sender convert to each user's local clock without a tz database.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  -- Local hour of day (0-23) the user wants the daily notification.
  reminder_hour integer not null default 8 check (reminder_hour between 0 and 23),
  -- Minutes east of UTC captured at subscribe time (e.g. Madrid +120, CDMX -360).
  tz_offset_min integer not null default 0 check (tz_offset_min between -840 and 840),
  -- Local day (user's calendar) of the last notification, to send at most one per day.
  last_notified_day date,
  created_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;

-- drop-if-exists first: this migration may already have been applied manually
-- via the SQL Editor, and the CI runner (supabase db push) must be able to
-- re-apply it without tripping on 42710 "policy already exists".
drop policy if exists "Users can view their own push subscriptions" on public.push_subscriptions;
create policy "Users can view their own push subscriptions"
  on public.push_subscriptions for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own push subscriptions" on public.push_subscriptions;
create policy "Users can insert their own push subscriptions"
  on public.push_subscriptions for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own push subscriptions" on public.push_subscriptions;
create policy "Users can update their own push subscriptions"
  on public.push_subscriptions for update
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own push subscriptions" on public.push_subscriptions;
create policy "Users can delete their own push subscriptions"
  on public.push_subscriptions for delete
  using (auth.uid() = user_id);

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id);

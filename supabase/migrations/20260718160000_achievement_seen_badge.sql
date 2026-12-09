-- Lets the client show a persistent "unseen achievement" badge on /logros,
-- for the case where the in-app toast/celebration was missed (backgrounded
-- app, navigated away before the staggered toast fired, etc). A row stays
-- unseen (seen_at null) until the user visits the achievements screen.
alter table public.user_achievements
  add column if not exists seen_at timestamptz;

create or replace function public.mark_achievements_seen()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.user_achievements
    set seen_at = now()
    where user_id = auth.uid() and seen_at is null;
end;
$$;

revoke all on function public.mark_achievements_seen() from public, anon;
grant execute on function public.mark_achievements_seen() to authenticated;

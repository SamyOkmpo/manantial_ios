
-- Lock down search_path
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin new.updated_at = now(); return new; end;
$$;

-- Revoke public EXECUTE on SECURITY DEFINER functions (they only need to run from triggers / server-side admin)
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.bump_streak(uuid) from public, anon;
-- bump_streak is called by server fn using service role, so authenticated does not need direct execute
revoke execute on function public.bump_streak(uuid) from authenticated;

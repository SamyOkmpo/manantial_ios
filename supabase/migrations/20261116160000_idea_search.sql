-- «Buscar por idea» (nov. 2026): la IA (Gemini) traduce una idea o un versículo
-- recordado a medias en CITAS; el texto lo pone la app. Caché compartida (la
-- misma idea no se vuelve a preguntar) y tope diario por persona para cuidar
-- la cuota. Idempotente (ver CLAUDE.md).

create table if not exists public.idea_search_cache (
  query_norm text primary key,
  refs jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.idea_search_cache enable row level security;
-- Solo el servidor (funciones de abajo) la lee y escribe.

create table if not exists public.idea_search_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  n int not null default 0,
  primary key (user_id, day)
);
alter table public.idea_search_usage enable row level security;

create or replace function public.get_idea_search(p_query text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select refs from public.idea_search_cache
   where query_norm = p_query and created_at > now() - interval '60 days';
$$;
revoke all on function public.get_idea_search(text) from public, anon;
grant execute on function public.get_idea_search(text) to authenticated;

create or replace function public.put_idea_search(p_query text, p_refs jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p_query is null or length(p_query) > 200
     or jsonb_typeof(p_refs) <> 'array' or jsonb_array_length(p_refs) > 8
     or length(p_refs::text) > 4000 then
    return;
  end if;
  insert into public.idea_search_cache (query_norm, refs)
  values (p_query, p_refs)
  on conflict (query_norm) do update set refs = excluded.refs, created_at = now();
end;
$$;
revoke all on function public.put_idea_search(text, jsonb) from public, anon;
grant execute on function public.put_idea_search(text, jsonb) to authenticated;

-- Cuenta una búsqueda NUEVA (no en caché) y dice si aún cabe en el día.
create or replace function public.use_idea_search(p_limit int)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  used int;
begin
  if auth.uid() is null then
    return false;
  end if;
  insert into public.idea_search_usage (user_id, day, n)
  values (auth.uid(), (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update set n = public.idea_search_usage.n + 1
  returning n into used;
  return used <= greatest(1, least(p_limit, 200));
end;
$$;
revoke all on function public.use_idea_search(int) from public, anon;
grant execute on function public.use_idea_search(int) to authenticated;

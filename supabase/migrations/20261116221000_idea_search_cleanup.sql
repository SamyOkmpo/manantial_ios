-- «Buscar por idea»: limpieza diaria (nov. 2026). La caché solo vale 60 días
-- (`get_idea_search` ignora lo más viejo) y el contador diario solo mira HOY,
-- pero las filas se quedaban para siempre. Idempotente (ver CLAUDE.md).

create extension if not exists pg_cron;

create or replace function public.cleanup_idea_search()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n_cache integer;
  n_usage integer;
begin
  delete from public.idea_search_cache
   where created_at < now() - interval '60 days';
  get diagnostics n_cache = row_count;

  -- Una semana de margen: el tope es por día UTC y no se mira hacia atrás.
  delete from public.idea_search_usage
   where day < (now() at time zone 'utc')::date - 7;
  get diagnostics n_usage = row_count;

  return n_cache + n_usage;
end;
$$;
revoke execute on function public.cleanup_idea_search() from public, anon, authenticated;

-- cron.schedule con el mismo nombre sobreescribe el job: re-aplicar es seguro.
select cron.schedule(
  'manantial-cleanup-idea-search',
  '45 4 * * *', -- diario a las 04:45 UTC (después de la de invitados)
  'select public.cleanup_idea_search();'
);

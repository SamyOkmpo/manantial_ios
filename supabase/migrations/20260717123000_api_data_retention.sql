-- Retención de datos derivados de API.Bible: sin esto las tres tablas crecen
-- para siempre y van comiendo el tamaño de la base de datos.
--
--   · api_bible_usage_log: Analytics solo mira 14 días; 90 días de historial
--     es margen de sobra para auditar.
--   · api_bible_search_cache: el lector ignora entradas de más de 30 días
--     (SEARCH_CACHE_MAX_AGE_MS en src/lib/apibible-server.ts) — las filas más
--     viejas son peso muerto.
--   · api_bible_chapters: pasados 30 días la entrada tampoco sirve ni como
--     fallback (CACHE_MAX_AGE_MS); un capítulo que se sigue leyendo se
--     refresca cada 14 días y nunca llega a esa edad.
--
-- Mismo patrón que manantial-cleanup-anonymous-users: función + pg_cron por
-- migración, nada manual. cron.schedule con el mismo nombre sobreescribe el
-- job existente, así que re-aplicar esta migración es seguro.

create extension if not exists pg_cron;

create or replace function public.purge_stale_api_bible_data()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  purged integer := 0;
  n integer;
begin
  delete from public.api_bible_usage_log
  where called_at < now() - interval '90 days';
  get diagnostics n = row_count;
  purged := purged + n;

  delete from public.api_bible_search_cache
  where fetched_at < now() - interval '30 days';
  get diagnostics n = row_count;
  purged := purged + n;

  delete from public.api_bible_chapters
  where fetched_at < now() - interval '30 days';
  get diagnostics n = row_count;
  purged := purged + n;

  return purged;
end;
$$;

revoke execute on function public.purge_stale_api_bible_data() from public, anon, authenticated;

select cron.schedule(
  'manantial-purge-stale-api-bible-data',
  '50 4 * * *', -- diario a las 04:50 UTC, tras la limpieza de invitados
  'select public.purge_stale_api_bible_data();'
);

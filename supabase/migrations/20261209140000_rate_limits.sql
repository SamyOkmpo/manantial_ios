-- Límites de uso del servidor (dic. 2026). Las funciones de Vercel no
-- comparten memoria (cada petición puede caer en otra instancia), así que el
-- contador vive aquí. Lo usan:
--  · API.Bible (capítulo, búsqueda, lista de versiones): SOLO cuando hay que
--    ir a API.Bible (lo que ya está en caché no cuenta), por IP.
--  · Explorar versículo / personajes (Gemini): por persona y día (más
--    estricto para invitados) y por IP y día (contra crear invitados en serie).
-- La clave es un HASH (de la IP o del usuario), nunca la IP en claro.
-- Solo lo llama el servidor (clave de servicio). Idempotente (ver CLAUDE.md).

create table if not exists public.rate_limits (
  bucket text not null,
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, key, window_start)
);
create index if not exists rate_limits_window_idx on public.rate_limits (window_start);

-- RLS sin políticas: nadie desde el cliente; el servidor usa la clave de
-- servicio, que se salta RLS.
alter table public.rate_limits enable row level security;

-- Cuenta un uso en la ventana actual (ventanas fijas de p_window segundos,
-- alineadas a la época: las de un día empiezan a las 00:00 UTC) y devuelve si
-- sigue dentro del tope.
create or replace function public.rate_limit_hit(
  p_bucket text,
  p_key text,
  p_window integer,
  p_max integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_start timestamptz;
  v_hits integer;
begin
  if p_window is null or p_window < 1 or p_max is null or p_max < 0 then
    raise exception 'invalid limit';
  end if;
  v_start := to_timestamp(floor(extract(epoch from now()) / p_window) * p_window);
  insert into public.rate_limits as r (bucket, key, window_start, hits)
  values (left(p_bucket, 64), left(p_key, 128), v_start, 1)
  on conflict (bucket, key, window_start) do update set hits = r.hits + 1
  returning r.hits into v_hits;
  return v_hits <= p_max;
end;
$$;
revoke all on function public.rate_limit_hit(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, text, integer, integer) to service_role;

-- Limpieza diaria: las ventanas más largas son de un día.
create extension if not exists pg_cron;

create or replace function public.cleanup_rate_limits()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  delete from public.rate_limits where window_start < now() - interval '2 days';
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.cleanup_rate_limits() from public, anon, authenticated;

-- cron.schedule con el mismo nombre sobreescribe el job: re-aplicar es seguro.
select cron.schedule(
  'manantial-cleanup-rate-limits',
  '15 5 * * *', -- diario a las 05:15 UTC
  'select public.cleanup_rate_limits();'
);

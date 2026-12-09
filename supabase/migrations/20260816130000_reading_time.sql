-- reading_time: segundos totales que cada usuario ha pasado LEYENDO de verdad
-- en el lector (tiempo en primer plano y con interacción reciente; el cliente
-- pausa al ocultar la app o quedar inactivo — ver src/hooks/useReadingTimer.ts).
-- Un único contador acumulado por usuario; el desglose por libro se deja para
-- una fase posterior.
--
-- Idempotente porque las migraciones se aplican con `supabase db push --linked`
-- en cada push a main.

create table if not exists public.reading_time (
  user_id uuid primary key references auth.users(id) on delete cascade,
  total_seconds bigint not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.reading_time enable row level security;

drop policy if exists "rt_select_own" on public.reading_time;
create policy "rt_select_own" on public.reading_time for select using (auth.uid() = user_id);

drop policy if exists "rt_insert_own" on public.reading_time;
create policy "rt_insert_own" on public.reading_time for insert with check (auth.uid() = user_id);

drop policy if exists "rt_update_own" on public.reading_time;
create policy "rt_update_own" on public.reading_time for update using (auth.uid() = user_id);

-- Incremento atómico: suma p_seconds al total del usuario y devuelve el nuevo
-- total. security invoker → corre con el rol del usuario, así que las políticas
-- RLS de arriba ya lo limitan a su propia fila. Tope defensivo de 3600 s por
-- llamada: un flush normal son segundos; un valor enorme sería un bug de
-- cliente, no lectura real.
create or replace function public.add_reading_time(p_seconds integer)
returns bigint
language plpgsql
security invoker
set search_path = public
as $$
declare
  new_total bigint;
begin
  if p_seconds is null or p_seconds <= 0 then
    select coalesce(total_seconds, 0) into new_total
      from reading_time where user_id = auth.uid();
    return coalesce(new_total, 0);
  end if;

  insert into reading_time (user_id, total_seconds, updated_at)
    values (auth.uid(), least(p_seconds, 3600), now())
  on conflict (user_id) do update
    set total_seconds = reading_time.total_seconds + least(p_seconds, 3600),
        updated_at = now()
  returning total_seconds into new_total;

  return new_total;
end;
$$;

revoke execute on function public.add_reading_time(integer) from public, anon;
grant execute on function public.add_reading_time(integer) to authenticated;

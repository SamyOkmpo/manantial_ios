-- Pestañas de lectura guardadas en la CUENTA (antes solo vivían en el
-- localStorage del dispositivo y se perdían al borrarse el almacenamiento o al
-- reinstalar). Una fila por usuario con la lista ligera de pestañas (sin
-- miniaturas: esas siguen siendo locales). Ver src/lib/reading-tabs-sync.ts.
--
-- `rev` es el momento (ms) del último cambio en el dispositivo que lo subió:
-- `save_reading_tabs` solo escribe si trae un rev MÁS NUEVO que el guardado,
-- así un dispositivo con una copia vieja no pisa la de otro.
--
-- Idempotente (if not exists / drop policy if exists / create or replace).

create table if not exists public.reading_tabs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tabs jsonb not null default '[]'::jsonb,
  active_id text,
  rev bigint not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.reading_tabs enable row level security;

drop policy if exists "rtabs_select_own" on public.reading_tabs;
create policy "rtabs_select_own" on public.reading_tabs
  for select using (auth.uid() = user_id);

drop policy if exists "rtabs_delete_own" on public.reading_tabs;
create policy "rtabs_delete_own" on public.reading_tabs
  for delete using (auth.uid() = user_id);

-- Las escrituras van SOLO por la función (comprobación de rev y de tamaño).

create or replace function public.save_reading_tabs(
  p_tabs jsonb,
  p_active_id text,
  p_rev bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  stored_rev bigint;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if jsonb_typeof(p_tabs) <> 'array' then
    raise exception 'tabs must be an array';
  end if;
  if jsonb_array_length(p_tabs) > 24 or octet_length(p_tabs::text) > 100000 then
    raise exception 'tabs too large';
  end if;

  insert into public.reading_tabs as rt (user_id, tabs, active_id, rev, updated_at)
  values (uid, p_tabs, left(p_active_id, 64), p_rev, now())
  on conflict (user_id) do update
    set tabs = excluded.tabs,
        active_id = excluded.active_id,
        rev = excluded.rev,
        updated_at = now()
    where rt.rev < excluded.rev;

  select rev into stored_rev from public.reading_tabs where user_id = uid;
  return jsonb_build_object('applied', stored_rev = p_rev, 'rev', stored_rev);
end;
$$;

revoke all on function public.save_reading_tabs(jsonb, text, bigint) from public, anon;
grant execute on function public.save_reading_tabs(jsonb, text, bigint) to authenticated;

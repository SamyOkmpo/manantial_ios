-- Racha renovada (nov. 2026):
--
-- 1. streak_grace_days: un registro por cada día que la racha CUBRIÓ sin
--    lectura. kind = 'grace' (gastó una gracia), 'rest' (día de reposo elegido)
--    o 'repair' (racha recuperada con el reto de 3 días). Antes solo quedaba
--    grace_used_on (UNA fecha aunque se cubrieran 2) y el calendario no podía
--    distinguir un día cubierto de uno perdido. NO va en reading_days: ese es
--    el calendario de días LEÍDOS (logros, reto del mes).
-- 2. Racha rota guardada (broken_streak / broken_on / broken_last): al
--    romperse ya no se pierde el número. Si se leen 3 días seguidos empezando
--    el día en que se rompió, bump_streak la RESTAURA sola (una vez cada 30
--    días y solo si el hueco fue de 7 días o menos).
-- 3. Día de reposo (rest_weekday, ISO 1 = lunes … 7 = domingo): ese día de la
--    semana no rompe la racha ni gasta gracia. Solo cuenta desde el día
--    SIGUIENTE a elegirlo (rest_weekday_since), para no poder elegir «ayer».
-- 4. bump_streak devuelve además grace_earned, grace_days (días cubiertos esta
--    vez), previous_streak, previous_longest, streak_broken, repair_offer y
--    streak_repaired, para que la celebración diga exactamente qué pasó.
-- 5. Los clientes ya no pueden escribir en streaks directamente (las
--    políticas insert/update permitían fijarse cualquier racha por REST); todo
--    pasa por funciones security definer. Ningún código escribía ahí.
--
-- Idempotente.

alter table public.streaks
  add column if not exists broken_streak integer,
  add column if not exists broken_on date,
  add column if not exists broken_last date,
  add column if not exists repair_used_on date,
  add column if not exists rest_weekday smallint,
  add column if not exists rest_weekday_since date;

do $$ begin
  alter table public.streaks
    add constraint streaks_rest_weekday_check check (rest_weekday between 1 and 7);
exception when duplicate_object then null;
end $$;

drop policy if exists "streaks_upsert_own" on public.streaks;
drop policy if exists "streaks_update_own" on public.streaks;

create table if not exists public.streak_grace_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  kind text not null default 'grace' check (kind in ('grace', 'rest', 'repair')),
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.streak_grace_days enable row level security;

drop policy if exists "streak_grace_days_select_own" on public.streak_grace_days;
create policy "streak_grace_days_select_own"
  on public.streak_grace_days for select
  using (auth.uid() = user_id);

-- Historial: el último día cubierto con gracia que se conocía.
insert into public.streak_grace_days (user_id, day, kind)
select user_id, grace_used_on, 'grace'
from public.streaks
where grace_used_on is not null
on conflict do nothing;

create or replace function public.bump_streak(p_day date default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.streaks%rowtype;
  uid uuid := auth.uid();
  today date;
  prev_streak integer;
  prev_longest integer;
  repair_offer boolean := false;
  new_streak integer;
  new_grace integer;
  grace_before integer;
  grace_cap integer;
  missed integer;
  rest_in_gap integer := 0;
  need integer;
  grace_consumed boolean := false;
  grace_earned boolean := false;
  broken boolean := false;
  repaired boolean := false;
  covered date[] := '{}';
  d date;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  -- ±1 día del reloj del servidor: tolera husos horarios sin dejar fabricar
  -- días arbitrarios.
  if p_day is null then
    today := current_date;
  elsif p_day between current_date - 1 and current_date + 1 then
    today := p_day;
  else
    today := current_date;
  end if;

  -- Calendario de lectura en la misma transacción (ver 20260926121000).
  insert into public.reading_days (user_id, day)
  values (uid, today)
  on conflict do nothing;

  select * into s from public.streaks where user_id = uid for update;

  if not found then
    insert into public.streaks (user_id, current_streak, longest_streak, last_active_date)
    values (uid, 1, 1, today)
    returning * into s;
    return jsonb_build_object(
      'day_completed', true,
      'grace_consumed', false,
      'grace_earned', false,
      'grace_days', '[]'::jsonb,
      'previous_streak', 0,
      'streak_broken', false,
      'streak_repaired', false,
      'current_streak', s.current_streak,
      'longest_streak', s.longest_streak,
      'last_active_date', s.last_active_date,
      'grace_available', s.grace_available
    );
  end if;

  -- Ya contado (mismo día, o «mañana» desde un huso adelantado).
  if s.last_active_date is not null and s.last_active_date >= today then
    return jsonb_build_object(
      'day_completed', false,
      'grace_consumed', false,
      'grace_earned', false,
      'grace_days', '[]'::jsonb,
      'previous_streak', s.current_streak,
      'streak_broken', false,
      'streak_repaired', false,
      'current_streak', s.current_streak,
      'longest_streak', s.longest_streak,
      'last_active_date', s.last_active_date,
      'grace_available', s.grace_available
    );
  end if;

  prev_streak := coalesce(s.current_streak, 0);
  prev_longest := coalesce(s.longest_streak, 0);
  new_grace := coalesce(s.grace_available, 1);
  missed := case when s.last_active_date is null then 0 else today - s.last_active_date - 1 end;

  if s.last_active_date is null or prev_streak = 0 then
    new_streak := 1;
  elsif missed = 0 then
    new_streak := prev_streak + 1;
  else
    -- Días de reposo dentro del hueco: no gastan gracia.
    if s.rest_weekday is not null then
      select count(*) into rest_in_gap
      from generate_series(s.last_active_date + 1, today - 1, interval '1 day') g(x)
      where extract(isodow from g.x)::int = s.rest_weekday
        and (s.rest_weekday_since is null or g.x::date >= s.rest_weekday_since);
    end if;
    need := missed - rest_in_gap;

    if need <= new_grace then
      -- La racha sobrevive; los días cubiertos no suman (+1, no +1+missed).
      new_streak := prev_streak + 1;
      new_grace := new_grace - need;
      grace_consumed := need > 0;
      for d in select g.x::date from generate_series(s.last_active_date + 1, today - 1, interval '1 day') g(x) loop
        insert into public.streak_grace_days (user_id, day, kind)
        values (
          uid, d,
          case when s.rest_weekday is not null
                and extract(isodow from d)::int = s.rest_weekday
                and (s.rest_weekday_since is null or d >= s.rest_weekday_since)
               then 'rest' else 'grace' end
        )
        on conflict do nothing;
        covered := covered || d;
      end loop;
    else
      -- Se rompe: se guarda para poder recuperarla.
      new_streak := 1;
      broken := true;
      repair_offer := prev_streak >= 3 and missed <= 7
        and (s.repair_used_on is null or s.repair_used_on <= today - 28);
    end if;
  end if;

  -- Recuperación: 3 días seguidos leyendo desde el día en que se rompió.
  if not broken
     and s.broken_streak is not null and s.broken_streak >= 3
     and s.broken_on is not null and s.broken_last is not null
     and today = s.broken_on + 2
     and new_streak = 3
     and (s.broken_on - s.broken_last - 1) between 1 and 7
     and (s.repair_used_on is null or s.repair_used_on <= today - 30) then
    for d in select g.x::date from generate_series(s.broken_last + 1, s.broken_on - 1, interval '1 day') g(x) loop
      insert into public.streak_grace_days (user_id, day, kind)
      values (uid, d, 'repair')
      on conflict do nothing;
    end loop;
    new_streak := s.broken_streak + 3;
    repaired := true;
  end if;

  -- Cada semana completa suma una gracia (tope 1, o 2 con 30+ días).
  grace_before := new_grace;
  grace_cap := case when new_streak >= 30 then 2 else 1 end;
  if new_streak % 7 = 0 then
    new_grace := greatest(new_grace, least(new_grace + 1, grace_cap));
  end if;
  grace_earned := new_grace > grace_before;

  update public.streaks
    set current_streak = new_streak,
        longest_streak = greatest(s.longest_streak, new_streak),
        last_active_date = today,
        grace_available = new_grace,
        grace_used_on = case when grace_consumed then today - 1 else s.grace_used_on end,
        broken_streak = case when broken then prev_streak
                             when repaired then null
                             else s.broken_streak end,
        broken_on = case when broken then today when repaired then null else s.broken_on end,
        broken_last = case when broken then s.last_active_date when repaired then null else s.broken_last end,
        repair_used_on = case when repaired then today else s.repair_used_on end,
        updated_at = now()
    where user_id = uid
    returning * into s;

  return jsonb_build_object(
    'day_completed', true,
    'grace_consumed', grace_consumed,
    'grace_earned', grace_earned,
    'grace_days', to_jsonb(covered),
    'previous_streak', prev_streak,
    'previous_longest', prev_longest,
    'streak_broken', broken,
    'repair_offer', repair_offer,
    'streak_repaired', repaired,
    'current_streak', s.current_streak,
    'longest_streak', s.longest_streak,
    'last_active_date', s.last_active_date,
    'grace_available', s.grace_available
  );
end;
$$;

revoke all on function public.bump_streak(date) from public, anon;
grant execute on function public.bump_streak(date) to authenticated;

-- Elegir (o quitar con null) el día de reposo. Cuenta desde mañana.
create or replace function public.set_rest_weekday(p_weekday smallint, p_today date default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  today date;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_weekday is not null and (p_weekday < 1 or p_weekday > 7) then
    raise exception 'invalid weekday';
  end if;
  if p_today is not null and p_today between current_date - 1 and current_date + 1 then
    today := p_today;
  else
    today := current_date;
  end if;

  insert into public.streaks (user_id, rest_weekday, rest_weekday_since)
  values (uid, p_weekday, today + 1)
  on conflict (user_id) do update
    set rest_weekday = excluded.rest_weekday,
        rest_weekday_since = excluded.rest_weekday_since,
        updated_at = now();

  return jsonb_build_object('rest_weekday', p_weekday, 'since', today + 1);
end;
$$;

revoke all on function public.set_rest_weekday(smallint, date) from public, anon;
grant execute on function public.set_rest_weekday(smallint, date) to authenticated;

-- claim_anonymous_user_data: cuerpo de 20260926121000 + streak_grace_days.
create or replace function public.claim_anonymous_user_data(p_from uuid, p_to uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  from_is_anon boolean;
begin
  if p_from is null or p_to is null or p_from = p_to then
    return jsonb_build_object('merged', false, 'reason', 'invalid-args');
  end if;

  -- SEGURIDAD CRÍTICA: sólo se puede reclamar (y borrar) una cuenta ANÓNIMA.
  select u.is_anonymous into from_is_anon from auth.users u where u.id = p_from;
  if from_is_anon is distinct from true then
    return jsonb_build_object('merged', false, 'reason', 'source-not-anonymous');
  end if;

  if not exists (select 1 from auth.users where id = p_to) then
    return jsonb_build_object('merged', false, 'reason', 'target-missing');
  end if;

  -- ── STREAKS: combinar. La cadena viva la manda la fecha de última lectura ──
  insert into public.streaks as t (
    user_id, current_streak, longest_streak, last_active_date, grace_available, grace_used_on, updated_at
  )
  select p_to, s.current_streak, s.longest_streak, s.last_active_date, s.grace_available, s.grace_used_on, now()
  from public.streaks s where s.user_id = p_from
  on conflict (user_id) do update set
    current_streak = case
      when excluded.last_active_date is not null
       and (t.last_active_date is null or excluded.last_active_date >= t.last_active_date)
      then excluded.current_streak
      else t.current_streak
    end,
    last_active_date = greatest(t.last_active_date, excluded.last_active_date),
    longest_streak = greatest(t.longest_streak, excluded.longest_streak),
    grace_available = greatest(coalesce(t.grace_available, 0), coalesce(excluded.grace_available, 0)),
    updated_at = now();

  -- ── reading_days: días de lectura que el destino no tenga ──
  insert into public.reading_days (user_id, day)
  select p_to, d.day from public.reading_days d where d.user_id = p_from
  on conflict (user_id, day) do nothing;

  -- ── streak_grace_days: días cubiertos (gracia, reposo, recuperación) ──
  insert into public.streak_grace_days (user_id, day, kind, created_at)
  select p_to, g.day, g.kind, g.created_at from public.streak_grace_days g where g.user_id = p_from
  on conflict (user_id, day) do nothing;

  -- ── reading_progress: conservar el read_at más antiguo por capítulo ──
  insert into public.reading_progress as t (user_id, book, chapter, read_at)
  select p_to, r.book, r.chapter, r.read_at from public.reading_progress r where r.user_id = p_from
  on conflict (user_id, book, chapter) do update set read_at = least(t.read_at, excluded.read_at);

  -- ── chapter_reads: registro de lecturas (una por capítulo y día) ──
  insert into public.chapter_reads (user_id, book, chapter, day, read_at)
  select p_to, cr.book, cr.chapter, cr.day, cr.read_at
  from public.chapter_reads cr where cr.user_id = p_from
  on conflict do nothing;

  -- ── user_achievements: logros que el destino no tenga ──
  insert into public.user_achievements (user_id, achievement_id, unlocked_at)
  select p_to, a.achievement_id, a.unlocked_at from public.user_achievements a where a.user_id = p_from
  on conflict (user_id, achievement_id) do nothing;

  -- ── favorites ──
  insert into public.favorites (user_id, book, chapter, verse, reference, text_snapshot, created_at)
  select p_to, f.book, f.chapter, f.verse, f.reference, f.text_snapshot, f.created_at
  from public.favorites f where f.user_id = p_from
  on conflict (user_id, book, chapter, verse) do nothing;

  -- ── highlights ──
  insert into public.highlights (user_id, book, chapter, verse, color, created_at)
  select p_to, h.book, h.chapter, h.verse, h.color, h.created_at
  from public.highlights h where h.user_id = p_from
  on conflict (user_id, book, chapter, verse) do nothing;

  -- ── notes: sin restricción única → reasignar todas al destino ──
  update public.notes set user_id = p_to where user_id = p_from;

  -- ── custom_highlight_colors: sin única; evitar duplicar el mismo hex ──
  insert into public.custom_highlight_colors (user_id, hex, created_at)
  select p_to, c.hex, c.created_at
  from public.custom_highlight_colors c
  where c.user_id = p_from
    and not exists (
      select 1 from public.custom_highlight_colors t
      where t.user_id = p_to and t.hex = c.hex
    );

  -- ── reading_position: una fila por usuario; quedarse con la más reciente ──
  insert into public.reading_position as t (user_id, book, chapter, updated_at)
  select p_to, rp.book, rp.chapter, rp.updated_at from public.reading_position rp where rp.user_id = p_from
  on conflict (user_id) do update set
    book = case when excluded.updated_at > t.updated_at then excluded.book else t.book end,
    chapter = case when excluded.updated_at > t.updated_at then excluded.chapter else t.chapter end,
    updated_at = greatest(t.updated_at, excluded.updated_at);

  -- Borrar la cuenta de invitado ya vaciada (la cascada limpia lo que quede).
  -- El guard is_anonymous es redundante con la comprobación de arriba, pero se
  -- repite aquí para que NUNCA se pueda borrar una cuenta real. Se hace en un
  -- sub-bloque con captura de excepción: la fusión (lo importante) ya está hecha
  -- y no debe deshacerse si el borrado fallara; el invitado abandonado lo barre
  -- igualmente el cron cleanup_anonymous_users.
  begin
    delete from auth.users where id = p_from and is_anonymous is true;
  exception when others then
    null;
  end;

  return jsonb_build_object('merged', true, 'from', p_from, 'to', p_to);
end;
$$;

-- Sólo service_role (la server function con clave de servicio) puede ejecutarla.
revoke all on function public.claim_anonymous_user_data(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_anonymous_user_data(uuid, uuid) to service_role;

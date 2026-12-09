-- Reclamar (fusionar) el progreso de una cuenta de INVITADO (anónima) hacia la
-- cuenta real recién creada.
--
-- Por qué hace falta: al enlazar Google desde una sesión de invitado
-- (src/lib/oauth.ts → linkIdentity) el MISMO id sólo se conserva si en Supabase
-- está activado Authentication → "Enable manual linking". Si está desactivado
-- (o la identidad de Google ya existía), el código cae a signInWithOAuth, que
-- crea un usuario NUEVO y deja la racha, los logros y los favoritos del invitado
-- huérfanos en la cuenta anónima. Esta función transfiere esos datos.
--
-- Seguridad: es SECURITY DEFINER y sólo la puede ejecutar service_role (nunca
-- authenticated/anon), así que sólo la invoca la server function claimGuestData
-- tras haber probado, canjeando el refresh_token del invitado, que el llamante
-- era dueño de esa sesión. Además rechaza cualquier origen que NO sea anónimo:
-- así nadie puede fusionar (ni borrar) los datos de otra cuenta real.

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

  -- ── reading_progress: conservar el read_at más antiguo por capítulo ──
  insert into public.reading_progress as t (user_id, book, chapter, read_at)
  select p_to, r.book, r.chapter, r.read_at from public.reading_progress r where r.user_id = p_from
  on conflict (user_id, book, chapter) do update set read_at = least(t.read_at, excluded.read_at);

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

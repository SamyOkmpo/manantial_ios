-- Moderación de la comunidad (dic. 2026), requisito de la App Store (1.2:
-- contenido generado por usuarios): DENUNCIAR contenido, BLOQUEAR personas,
-- aceptar los TÉRMINOS antes de comentar, un filtro básico de palabras
-- ofensivas en el servidor y herramientas para que el admin actúe (ocultar,
-- borrar, expulsar) en menos de 24 h.
-- Todo idempotente (ver CLAUDE.md).

-- ── Columnas nuevas ──────────────────────────────────────────────────────
-- Cuándo aceptó los términos de la comunidad (null = aún no: no puede comentar).
alter table public.profiles add column if not exists terms_accepted_at timestamptz;
-- Expulsado por moderación (null = no). Solo lo cambia un admin.
alter table public.profiles add column if not exists banned_at timestamptz;
-- Comentario ocultado por moderación: solo lo ve el admin.
alter table public.community_post_comments add column if not exists hidden_at timestamptz;

-- `banned_at` es tan sensible como `role`: el disparador que ya protege `role`
-- (20261117200000) lo protege también. Mismo cuerpo + la columna nueva.
create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Sin usuario = servidor (service_role), SQL Editor o migración: permitido.
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.role, 'user') <> 'user' and not public.is_admin() then
      new.role := 'user';
    end if;
    if new.banned_at is not null and not public.is_admin() then
      new.banned_at := null;
    end if;
    return new;
  end if;
  if new.role is distinct from old.role and not public.is_admin() then
    raise exception 'No puedes cambiar el permiso de esta cuenta'
      using errcode = '42501';
  end if;
  if new.banned_at is distinct from old.banned_at and not public.is_admin() then
    raise exception 'No puedes cambiar el estado de esta cuenta'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_profile_role() from public, anon, authenticated;

-- ── Bloqueos ─────────────────────────────────────────────────────────────
-- Bloquear oculta en LOS DOS sentidos: no veo sus comentarios ni sus avisos,
-- no ve los míos, y nadie puede pedirle amistad al otro. Se escribe solo por
-- block_user / unblock_user.
create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);

alter table public.user_blocks enable row level security;

drop policy if exists "Users read own blocks" on public.user_blocks;
create policy "Users read own blocks" on public.user_blocks
  for select using (auth.uid() = blocker_id);
grant select on public.user_blocks to authenticated;

-- ¿Hay un bloqueo entre estas dos personas (en cualquier sentido)?
create or replace function public.blocked_between(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_a is not null and p_b is not null and exists (
    select 1 from public.user_blocks b
     where (b.blocker_id = p_a and b.blocked_id = p_b)
        or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;
revoke all on function public.blocked_between(uuid, uuid) from public, anon, authenticated;

-- Lo mismo respecto a quien hace la petición (lo usan las políticas RLS: por
-- eso lo pueden ejecutar anon y authenticated; sin sesión siempre es false).
create or replace function public.is_blocked_pair(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.blocked_between(auth.uid(), p_other);
$$;
revoke all on function public.is_blocked_pair(uuid) from public;
grant execute on function public.is_blocked_pair(uuid) to anon, authenticated;

create or replace function public.block_user(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'account required';
  end if;
  if p_user is null or p_user = me
     or not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'invalid user';
  end if;
  insert into public.user_blocks (blocker_id, blocked_id)
  values (me, p_user) on conflict do nothing;
  -- Fuera amistad (y solicitudes) y los avisos entre los dos.
  delete from public.friendships
   where (requester_id = me and addressee_id = p_user)
      or (requester_id = p_user and addressee_id = me);
  delete from public.notifications
   where (user_id = me and actor_id = p_user)
      or (user_id = p_user and actor_id = me);
end;
$$;
revoke all on function public.block_user(uuid) from public, anon;
grant execute on function public.block_user(uuid) to authenticated;

create or replace function public.unblock_user(p_user uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.user_blocks
   where blocker_id = auth.uid() and blocked_id = p_user;
$$;
revoke all on function public.unblock_user(uuid) from public, anon;
grant execute on function public.unblock_user(uuid) to authenticated;

-- Avisos: ni se crean ni se ven entre personas bloqueadas.
create or replace function public.notifications_skip_blocked()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.blocked_between(new.user_id, new.actor_id) then
    return null;
  end if;
  return new;
end;
$$;
revoke execute on function public.notifications_skip_blocked() from public, anon, authenticated;

drop trigger if exists notifications_skip_blocked on public.notifications;
create trigger notifications_skip_blocked
  before insert on public.notifications
  for each row execute function public.notifications_skip_blocked();

drop policy if exists "Users read own notifications" on public.notifications;
create policy "Users read own notifications" on public.notifications
  for select using (auth.uid() = user_id and not public.is_blocked_pair(actor_id));

-- Amistad: entre personas bloqueadas no se crea ni se acepta (en silencio:
-- quien fue bloqueado no se entera).
create or replace function public.friendships_skip_blocked()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.blocked_between(new.requester_id, new.addressee_id) then
    return null;
  end if;
  return new;
end;
$$;
revoke execute on function public.friendships_skip_blocked() from public, anon, authenticated;

drop trigger if exists friendships_skip_blocked on public.friendships;
create trigger friendships_skip_blocked
  before insert or update on public.friendships
  for each row execute function public.friendships_skip_blocked();

-- ── Denuncias ────────────────────────────────────────────────────────────
-- Una por persona y contenido (volver a denunciar actualiza la misma).
-- `snapshot`: copia del contenido al denunciar (el admin lo ve aunque se
-- borre). Se crean SOLO con report_content (el servidor rellena autor y copia
-- en comentarios y perfiles; no se fía del cliente).
create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('comment', 'profile', 'ai_answer')),
  target_id text not null check (char_length(target_id) between 1 and 300),
  target_user_id uuid references public.profiles(id) on delete set null,
  reason text not null check (reason in (
    'offensive', 'harassment', 'hate', 'sexual', 'violence', 'spam', 'false_info', 'other'
  )),
  details text check (char_length(details) <= 1000),
  snapshot text check (char_length(snapshot) <= 4000),
  context jsonb,
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  action text check (action in ('none', 'hidden', 'deleted', 'banned')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null,
  unique (reporter_id, target_type, target_id)
);
create index if not exists content_reports_status_idx
  on public.content_reports (status, created_at desc);
create index if not exists content_reports_target_idx
  on public.content_reports (target_type, target_id);

alter table public.content_reports enable row level security;

drop policy if exists "Reporters read own reports" on public.content_reports;
create policy "Reporters read own reports" on public.content_reports
  for select using (auth.uid() = reporter_id or public.is_admin());

drop policy if exists "Admins update reports" on public.content_reports;
create policy "Admins update reports" on public.content_reports
  for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins delete reports" on public.content_reports;
create policy "Admins delete reports" on public.content_reports
  for delete using (public.is_admin());

grant select, update, delete on public.content_reports to authenticated;

-- ¿Lo denuncié yo? (para ocultárselo a quien lo denunció)
create or replace function public.reported_by_me(p_type text, p_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from public.content_reports r
     where r.reporter_id = auth.uid() and r.target_type = p_type and r.target_id = p_id
  );
$$;
revoke all on function public.reported_by_me(text, text) from public;
grant execute on function public.reported_by_me(text, text) to anon, authenticated;

create or replace function public.report_content(
  p_type text,
  p_id text,
  p_reason text,
  p_details text default null,
  p_snapshot text default null,
  p_context jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  v_user uuid;
  v_snapshot text;
  v_context jsonb;
  v_id uuid;
begin
  if me is null then
    raise exception 'account required';
  end if;
  -- Tope contra el abuso de denuncias.
  if (select count(*) from public.content_reports
       where reporter_id = me and created_at > now() - interval '1 day') >= 30 then
    raise exception 'too many reports';
  end if;

  if p_type in ('comment', 'profile')
     and p_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'invalid target';
  end if;

  if p_type = 'comment' then
    select c.user_id, c.body, jsonb_build_object('post_id', c.post_id)
      into v_user, v_snapshot, v_context
      from public.community_post_comments c
     where c.id = p_id::uuid;
    if not found then
      raise exception 'not found';
    end if;
  elsif p_type = 'profile' then
    select p.id, coalesce(p.display_name, ''), jsonb_build_object('avatar_url', p.avatar_url)
      into v_user, v_snapshot, v_context
      from public.profiles p
     where p.id = p_id::uuid;
    if not found then
      raise exception 'not found';
    end if;
  elsif p_type = 'ai_answer' then
    v_user := null;
    v_snapshot := left(p_snapshot, 4000);
    v_context := p_context;
  else
    raise exception 'invalid target';
  end if;

  if v_user = me then
    raise exception 'cannot report yourself';
  end if;

  insert into public.content_reports
    (reporter_id, target_type, target_id, target_user_id, reason, details, snapshot, context)
  values
    (me, p_type, p_id, v_user, p_reason, nullif(left(trim(coalesce(p_details, '')), 1000), ''),
     v_snapshot, v_context)
  on conflict (reporter_id, target_type, target_id) do update
    set reason = excluded.reason,
        details = excluded.details,
        snapshot = excluded.snapshot,
        status = 'open',
        action = null,
        resolved_at = null,
        resolved_by = null,
        created_at = now()
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.report_content(text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.report_content(text, text, text, text, text, jsonb) to authenticated;

-- ── Comentarios: qué se ve ───────────────────────────────────────────────
-- Fuera: los ocultados por moderación, los de personas bloqueadas (en los dos
-- sentidos) y los que yo denuncié. El admin lo ve todo (para moderar).
drop policy if exists "Anyone can read comments" on public.community_post_comments;
create policy "Anyone can read comments" on public.community_post_comments
  for select using (
    public.is_admin()
    or (
      hidden_at is null
      and not public.is_blocked_pair(user_id)
      and not public.reported_by_me('comment', id::text)
    )
  );

-- ── Comentarios: antes de guardar ────────────────────────────────────────
-- Filtro BÁSICO de palabras ofensivas (insultos y groserías comunes en
-- español, y algunas en inglés). Se normaliza (minúsculas, sin tildes, «leet»
-- simple) y se buscan palabras COMPLETAS: «putativo», «disputa» o «computadora»
-- no saltan. Se evitan palabras con un uso bíblico normal («zorra» en Lucas
-- 13:32, «perra», «necio»…).
create or replace function public.is_offensive(p_text text)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  v text;
begin
  if p_text is null then
    return false;
  end if;
  v := translate(
    lower(p_text),
    'áàäâãéèëêíìïîóòöôõúùüû0134578@$',
    'aaaaaeeeeiiiiooooouuuuoieastbas'
  );
  return v ~ (
    '\m(' ||
    'put[ao]s?|putit[ao]s?|putazos?|puter[oa]s?|hijueputas?|hdp|hpt|' ||
    'pendej[oa]s?|pendejadas?|cabron(es|a|as)?|mierdas?|verg[ao]s?|vergazos?|' ||
    'chinga\w*|jodete|jodanse|joder|follar(te|la|lo)?|coño|culer[oa]s?|' ||
    'malparid[oa]s?|malnacid[oa]s?|maricon(es)?|marica|maricas|' ||
    'gilipollas|imbecil(es)?|idiotas?|estupid[oa]s?|subnormal(es)?|' ||
    'mamahuevos?|mamaguevos?|mamon(es|a|as)?|huevon(es|a|as)?|pajer[oa]s?|' ||
    'sudacas?|negratas?|travelos?|bolleras?|tortilleras?|' ||
    'matate|suicidate|muerete|' ||
    'fuck\w*|shit|bitch(es)?|asshole|nigg\w*|faggots?' ||
    ')\M'
  );
end;
$$;
grant execute on function public.is_offensive(text) to authenticated;

create or replace function public.community_comment_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_terms timestamptz;
  v_banned timestamptz;
begin
  -- Servidor / SQL Editor: sin comprobaciones.
  if auth.uid() is null then
    return new;
  end if;
  select p.terms_accepted_at, p.banned_at into v_terms, v_banned
    from public.profiles p where p.id = new.user_id;
  if v_banned is not null then
    raise exception 'account_suspended' using errcode = '42501';
  end if;
  if v_terms is null then
    raise exception 'terms_required' using errcode = 'P0001';
  end if;
  if public.is_offensive(new.body) then
    raise exception 'offensive_content' using errcode = 'P0001';
  end if;
  -- Contra el spam: como mucho 6 comentarios por minuto.
  if (select count(*) from public.community_post_comments c
       where c.user_id = new.user_id and c.created_at > now() - interval '1 minute') >= 6 then
    raise exception 'too_fast' using errcode = 'P0001';
  end if;
  -- No se responde a quien te bloqueó (o a quien bloqueaste).
  if new.parent_id is not null and exists (
    select 1 from public.community_post_comments c
     where c.id in (new.parent_id, coalesce(new.reply_to_id, new.parent_id))
       and public.blocked_between(new.user_id, c.user_id)
  ) then
    raise exception 'blocked' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.community_comment_guard() from public, anon, authenticated;

drop trigger if exists community_comment_guard on public.community_post_comments;
create trigger community_comment_guard
  before insert on public.community_post_comments
  for each row execute function public.community_comment_guard();

-- Aceptar los términos de la comunidad (una vez; se guarda la PRIMERA fecha).
create or replace function public.accept_community_terms()
returns timestamptz
language sql
security definer
set search_path = public
as $$
  update public.profiles
     set terms_accepted_at = coalesce(terms_accepted_at, now())
   where id = auth.uid()
  returning terms_accepted_at;
$$;
revoke all on function public.accept_community_terms() from public, anon;
grant execute on function public.accept_community_terms() to authenticated;

-- ── Admin: resolver una denuncia ─────────────────────────────────────────
-- p_action: 'dismiss' (no infringe), 'resolve' (resuelta sin tocar nada),
-- 'hide' (comentario oculto / perfil sin nombre ni foto), 'delete' (borra el
-- comentario) o 'ban' (expulsa al autor: no puede comentar y se ocultan todos
-- sus comentarios). Se cierran a la vez TODAS las denuncias abiertas del
-- mismo contenido.
create or replace function public.admin_resolve_report(p_report uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.content_reports;
  v_action text;
  v_status text := 'resolved';
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into r from public.content_reports where id = p_report;
  if not found then
    raise exception 'not found';
  end if;

  if p_action = 'dismiss' then
    v_status := 'dismissed';
    v_action := 'none';
  elsif p_action = 'resolve' then
    v_action := 'none';
  elsif p_action = 'hide' then
    v_action := 'hidden';
    if r.target_type = 'comment' then
      update public.community_post_comments set hidden_at = now()
       where id = r.target_id::uuid and hidden_at is null;
    elsif r.target_type = 'profile' then
      update public.profiles set display_name = null, avatar_url = null
       where id = r.target_id::uuid;
    end if;
  elsif p_action = 'delete' then
    v_action := 'deleted';
    if r.target_type = 'comment' then
      delete from public.community_post_comments where id = r.target_id::uuid;
    end if;
  elsif p_action = 'ban' then
    v_action := 'banned';
    if r.target_user_id is null then
      raise exception 'no author';
    end if;
    if exists (select 1 from public.profiles where id = r.target_user_id and role = 'admin') then
      raise exception 'cannot ban an admin';
    end if;
    update public.profiles set banned_at = now()
     where id = r.target_user_id and banned_at is null;
    update public.community_post_comments set hidden_at = now()
     where user_id = r.target_user_id and hidden_at is null;
  else
    raise exception 'invalid action';
  end if;

  update public.content_reports
     set status = v_status, action = v_action, resolved_at = now(), resolved_by = auth.uid()
   where (id = p_report)
      or (target_type = r.target_type and target_id = r.target_id and status = 'open');
end;
$$;
revoke all on function public.admin_resolve_report(uuid, text) from public, anon;
grant execute on function public.admin_resolve_report(uuid, text) to authenticated;

-- Readmitir a alguien expulsado (sus comentarios siguen ocultos; el admin
-- puede borrarlos o dejarlos así).
create or replace function public.admin_unban_user(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.profiles set banned_at = null where id = p_user;
end;
$$;
revoke all on function public.admin_unban_user(uuid) from public, anon;
grant execute on function public.admin_unban_user(uuid) to authenticated;

-- ── Perfil público: + bloqueo ────────────────────────────────────────────
-- Mismo contenido que 20261116150000 + `blocked` ('by_me' | 'by_them' | null).
-- Con un bloqueo de por medio no se devuelve la constancia.
create or replace function public.get_public_profile(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  v_blocked text;
  v jsonb;
begin
  v_blocked := case
    when me is null or p_user = me then null
    when exists (select 1 from public.user_blocks b
                  where b.blocker_id = me and b.blocked_id = p_user) then 'by_me'
    when exists (select 1 from public.user_blocks b
                  where b.blocker_id = p_user and b.blocked_id = me) then 'by_them'
    else null
  end;

  if v_blocked is not null then
    select jsonb_build_object(
      'id', p.id,
      'display_name', case when v_blocked = 'by_me' then p.display_name end,
      'avatar_url', case when v_blocked = 'by_me' then p.avatar_url end,
      'blocked', v_blocked,
      'friendship', 'none',
      'can_befriend', false
    ) into v
    from public.profiles p where p.id = p_user;
    return v;
  end if;

  select jsonb_build_object(
    'id', p.id,
    'display_name', p.display_name,
    'avatar_url', p.avatar_url,
    'created_at', p.created_at,
    'streak', public.live_streak(p.id),
    'longest_streak', coalesce((
      select s.longest_streak from public.streaks s where s.user_id = p.id
    ), 0),
    'chapters', (
      select count(*) from public.reading_progress r where r.user_id = p.id
    ),
    'achievements', coalesce((
      select jsonb_agg(a.achievement_id order by a.unlocked_at desc)
        from public.user_achievements a
       where a.user_id = p.id
    ), '[]'::jsonb),
    'friends', (
      select count(*) from public.friendships f
       where f.status = 'accepted' and p.id in (f.requester_id, f.addressee_id)
    ),
    'congrats', (
      select count(*)::int from public.notifications n
       where n.user_id = p.id and n.kind = 'congrats'
    ),
    'friendship', case
      when p.id = me then 'self'
      else coalesce((
        select case
                 when f.status = 'accepted' then 'friends'
                 when f.status = 'cancelled' then 'none'
                 when f.requester_id = me then 'outgoing'
                 when f.status = 'pending' then 'incoming'
                 else 'declined'
               end
          from public.friendships f
         where (f.requester_id = me and f.addressee_id = p.id)
            or (f.requester_id = p.id and f.addressee_id = me)
      ), 'none')
    end,
    'can_befriend', public.is_real_account(p.id),
    'blocked', null
  ) into v
  from public.profiles p
  where p.id = p_user;
  return v;
end;
$$;
revoke all on function public.get_public_profile(uuid) from public, anon;
grant execute on function public.get_public_profile(uuid) to authenticated;

-- Amigos (nov. 2026): solicitudes de amistad entre cuentas reales. Amistad
-- ACEPTADA por los dos lados (no «seguidores»): es la base para compartir
-- más adelante cosas solo con quien uno aceptó.
-- Idempotente (ver CLAUDE.md).

-- Una fila por pareja. `declined`: el destinatario la rechazó; se conserva
-- para que no puedan volver a pedírsela una y otra vez (quien la envió sigue
-- viéndola como «enviada»). Quien la rechazó —quizá sin querer— puede
-- ACEPTARLA después: sigue en su lista de rechazadas y en el perfil del otro.
-- `cancelled`: quien la envió canceló una que le habían rechazado (él solo ve
-- que la canceló). Puede volver a pedirla, pero solo se reabre de verdad
-- pasados 30 días del rechazo; antes vuelve a quedar rechazada en silencio.
create table if not exists public.friendships (
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  primary key (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);
create unique index if not exists friendships_pair_idx
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists friendships_addressee_idx
  on public.friendships (addressee_id, status);

alter table public.friendships enable row level security;

-- Cada quien ve solo las suyas; se escribe SOLO por las funciones de abajo.
drop policy if exists "Users read own friendships" on public.friendships;
create policy "Users read own friendships" on public.friendships
  for select using (auth.uid() in (requester_id, addressee_id));
grant select on public.friendships to authenticated;

-- ── Avisos de amistad en Actividad ───────────────────────────────────────
-- Los avisos ya no son solo de comentarios: post y comentario pasan a ser
-- opcionales y se añaden dos tipos.
alter table public.notifications alter column post_id drop not null;
alter table public.notifications alter column comment_id drop not null;
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('comment_like', 'comment_reply', 'friend_request', 'friend_accept'));
-- Sin comentario, el índice único de siempre no evita repetidos (NULL).
create unique index if not exists notifications_friend_idx
  on public.notifications (user_id, actor_id, kind) where comment_id is null;

create or replace function public.is_real_account(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from auth.users u
     where u.id = p_user and coalesce(u.is_anonymous, false) = false
  );
$$;
revoke all on function public.is_real_account(uuid) from public, anon, authenticated;

-- Pedir amistad. Si la otra persona ya me la había pedido, queda aceptada.
-- Devuelve el estado resultante visto por mí: 'outgoing' | 'friends'.
create or replace function public.send_friend_request(p_user uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  f public.friendships;
begin
  if me is null or not public.is_real_account(me) then
    raise exception 'account required';
  end if;
  if p_user is null or p_user = me or not public.is_real_account(p_user) then
    raise exception 'invalid user';
  end if;

  select * into f from public.friendships
   where (requester_id = me and addressee_id = p_user)
      or (requester_id = p_user and addressee_id = me);

  if found then
    if f.status = 'accepted' then
      return 'friends';
    end if;
    if f.requester_id = me then
      if f.status = 'cancelled' then
        if f.responded_at < now() - interval '30 days' then
          -- Pasó tiempo desde el rechazo: se puede volver a pedir de verdad.
          update public.friendships
             set status = 'pending', created_at = now(), responded_at = null
           where requester_id = me and addressee_id = p_user;
          insert into public.notifications (user_id, actor_id, kind)
          values (p_user, me, 'friend_request') on conflict do nothing;
        else
          -- Aún no: vuelve a quedar rechazada, sin avisar a nadie.
          update public.friendships set status = 'declined'
           where requester_id = me and addressee_id = p_user;
        end if;
      end if;
      -- Ya enviada (o rechazada en silencio): nada nuevo.
      return 'outgoing';
    end if;
    if f.status = 'cancelled' then
      -- Me la pidió, la rechacé y él la retiró: ahora la pido yo, de cero.
      delete from public.friendships
       where requester_id = p_user and addressee_id = me;
    else
    -- Me la había pedido (aunque la hubiera rechazado): aceptar.
    update public.friendships
       set status = 'accepted', responded_at = now()
     where requester_id = p_user and addressee_id = me;
    delete from public.notifications
     where kind = 'friend_request' and user_id = me and actor_id = p_user;
    insert into public.notifications (user_id, actor_id, kind)
    values (p_user, me, 'friend_accept') on conflict do nothing;
    return 'friends';
    end if;
  end if;

  -- Tope de solicitudes pendientes, contra el envío masivo.
  if (select count(*) from public.friendships
       where requester_id = me and status in ('pending', 'declined')) >= 50 then
    raise exception 'too many pending requests';
  end if;

  insert into public.friendships (requester_id, addressee_id) values (me, p_user);
  insert into public.notifications (user_id, actor_id, kind)
  values (p_user, me, 'friend_request') on conflict do nothing;
  return 'outgoing';
end;
$$;
revoke all on function public.send_friend_request(uuid) from public, anon;
grant execute on function public.send_friend_request(uuid) to authenticated;

-- Responder a una solicitud recibida. Aceptar vale también para una que se
-- había rechazado (arrepentirse); rechazar, solo para una pendiente.
create or replace function public.respond_friend_request(p_user uuid, p_accept boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  update public.friendships
     set status = case when p_accept then 'accepted' else 'declined' end,
         responded_at = now()
   where requester_id = p_user and addressee_id = me
     and (status = 'pending' or (p_accept and status = 'declined'));
  if not found then
    return 'none';
  end if;
  delete from public.notifications
   where kind = 'friend_request' and user_id = me and actor_id = p_user;
  if p_accept then
    insert into public.notifications (user_id, actor_id, kind)
    values (p_user, me, 'friend_accept') on conflict do nothing;
    return 'friends';
  end if;
  return 'declined';
end;
$$;
revoke all on function public.respond_friend_request(uuid, boolean) from public, anon;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;

-- Dejar de ser amigos, o cancelar una solicitud que envié. Una solicitud que
-- me rechazaron NO se borra (podría volver a pedirla sin fin): queda
-- `cancelled`, que para mí se ve igual que haberla cancelado.
create or replace function public.remove_friend(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  delete from public.friendships
   where status = 'accepted'
     and ((requester_id = me and addressee_id = p_user)
       or (requester_id = p_user and addressee_id = me));
  delete from public.friendships
   where status = 'pending' and requester_id = me and addressee_id = p_user;
  update public.friendships set status = 'cancelled'
   where status = 'declined' and requester_id = me and addressee_id = p_user;
  delete from public.notifications
   where kind in ('friend_request', 'friend_accept')
     and ((user_id = me and actor_id = p_user) or (user_id = p_user and actor_id = me));
end;
$$;
revoke all on function public.remove_friend(uuid) from public, anon;
grant execute on function public.remove_friend(uuid) to authenticated;

-- Racha viva de alguien (misma regla que el perfil público).
create or replace function public.live_streak(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select s.current_streak from public.streaks s
     where s.user_id = p_user
       and s.last_active_date >= (now() at time zone 'utc')::date - 3
  ), 0);
$$;
revoke all on function public.live_streak(uuid) from public, anon, authenticated;

-- Mis amigos y mis solicitudes (recibidas y enviadas).
create or replace function public.get_friends()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end as other,
           f.status,
           f.requester_id = auth.uid() as sent,
           coalesce(f.responded_at, f.created_at) as at
      from public.friendships f
     where auth.uid() in (f.requester_id, f.addressee_id)
  ), rows as (
    select m.status, m.sent, m.at,
           jsonb_build_object(
             'id', p.id,
             'display_name', p.display_name,
             'avatar_url', p.avatar_url,
             'streak', public.live_streak(p.id)
           ) as j,
           public.live_streak(p.id) as streak,
           p.display_name
      from mine m join public.profiles p on p.id = m.other
  )
  select jsonb_build_object(
    'friends', coalesce((
      select jsonb_agg(j order by streak desc, display_name) from rows where status = 'accepted'
    ), '[]'::jsonb),
    'incoming', coalesce((
      select jsonb_agg(j order by at desc) from rows where status = 'pending' and not sent
    ), '[]'::jsonb),
    -- Las que rechacé: puedo aceptarlas después.
    'declined', coalesce((
      select jsonb_agg(j order by at desc) from rows where status = 'declined' and not sent
    ), '[]'::jsonb),
    -- Las rechazadas siguen saliendo como enviadas (el rechazo es silencioso).
    'outgoing', coalesce((
      select jsonb_agg(j order by at desc) from rows where status in ('pending', 'declined') and sent
    ), '[]'::jsonb)
  );
$$;
revoke all on function public.get_friends() from public, anon;
grant execute on function public.get_friends() to authenticated;

-- Perfil público: + n.º de amigos y mi relación con esa persona
-- ('self' | 'friends' | 'outgoing' | 'incoming' | 'declined' | 'none';
-- 'declined' = me la pidió y la rechacé: aún puedo aceptarla).
create or replace function public.get_public_profile(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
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
    'friendship', case
      when p.id = auth.uid() then 'self'
      else coalesce((
        select case
                 when f.status = 'accepted' then 'friends'
                 when f.status = 'cancelled' then 'none'
                 when f.requester_id = auth.uid() then 'outgoing'
                 when f.status = 'pending' then 'incoming'
                 else 'declined'
               end
          from public.friendships f
         where (f.requester_id = auth.uid() and f.addressee_id = p.id)
            or (f.requester_id = p.id and f.addressee_id = auth.uid())
      ), 'none')
    end,
    -- Un invitado tiene perfil pero no puede tener amigos.
    'can_befriend', public.is_real_account(p.id)
  )
  from public.profiles p
  where p.id = p_user;
$$;
revoke all on function public.get_public_profile(uuid) from public, anon;
grant execute on function public.get_public_profile(uuid) to authenticated;

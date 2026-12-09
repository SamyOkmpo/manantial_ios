-- Felicitar a los amigos (nov. 2026). Cuando alguien consigue un logro o hito
-- RARO o superior (los comunes no: llegan muchos al empezar), sus amigos lo
-- ven en Actividad («María alcanzó Mes sereno») con un botón «Felicitar» de un
-- toque; quien lo ganó recibe «Juan te felicitó por Mes sereno». Sin texto
-- libre (nada que moderar) y sin push. Idempotente (ver CLAUDE.md).

alter table public.notifications add column if not exists achievement_id text;
-- En mi aviso «X consiguió…»: si ya lo felicité (para pintar «Felicitado»).
alter table public.notifications add column if not exists congratulated boolean not null default false;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in (
    'comment_like', 'comment_reply', 'friend_request', 'friend_accept',
    'friend_achievement', 'congrats'
  ));

-- El índice de avisos de amistad (sin comentario) no debe tragarse los de
-- logros: con él solo cabría UN «X consiguió…» por amigo para siempre.
drop index if exists public.notifications_friend_idx;
create unique index if not exists notifications_friend_idx
  on public.notifications (user_id, actor_id, kind)
  where comment_id is null and achievement_id is null;
create unique index if not exists notifications_achievement_idx
  on public.notifications (user_id, actor_id, kind, achievement_id)
  where achievement_id is not null;

-- Anunciar a mis amigos logros RECIÉN conseguidos. Lo llama el servidor al
-- sincronizar (solo los celebrados, ya sin los comunes); aquí se comprueba que
-- de verdad son míos y de hace un momento, así nadie anuncia lo que no ganó ni
-- reanuncia logros viejos.
create or replace function public.announce_achievements(p_ids text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or p_ids is null or array_length(p_ids, 1) is null then
    return;
  end if;
  insert into public.notifications (user_id, actor_id, kind, achievement_id)
  select case when f.requester_id = me then f.addressee_id else f.requester_id end,
         me, 'friend_achievement', ua.achievement_id
    from public.user_achievements ua
    join public.friendships f
      on f.status = 'accepted' and me in (f.requester_id, f.addressee_id)
   where ua.user_id = me
     and ua.achievement_id = any (p_ids[1:5])
     and ua.unlocked_at > now() - interval '15 minutes'
  on conflict do nothing;
end;
$$;
revoke all on function public.announce_achievements(text[]) from public, anon;
grant execute on function public.announce_achievements(text[]) to authenticated;

-- Felicitar: solo a un amigo y por un logro que de verdad tiene.
create or replace function public.congratulate_friend(p_user uuid, p_achievement text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or p_user is null or p_user = me then
    return false;
  end if;
  if not exists (
    select 1 from public.friendships f
     where f.status = 'accepted'
       and ((f.requester_id = me and f.addressee_id = p_user)
         or (f.requester_id = p_user and f.addressee_id = me))
  ) then
    return false;
  end if;
  if not exists (
    select 1 from public.user_achievements ua
     where ua.user_id = p_user and ua.achievement_id = p_achievement
  ) then
    return false;
  end if;
  insert into public.notifications (user_id, actor_id, kind, achievement_id)
  values (p_user, me, 'congrats', p_achievement)
  on conflict do nothing;
  update public.notifications
     set congratulated = true
   where user_id = me and actor_id = p_user
     and kind = 'friend_achievement' and achievement_id = p_achievement;
  return true;
end;
$$;
revoke all on function public.congratulate_friend(uuid, text) from public, anon;
grant execute on function public.congratulate_friend(uuid, text) to authenticated;

-- Dejar de ser amigos también quita sus avisos de logros y felicitaciones.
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
   where kind in ('friend_request', 'friend_accept', 'friend_achievement', 'congrats')
     and ((user_id = me and actor_id = p_user) or (user_id = p_user and actor_id = me));
end;
$$;
revoke all on function public.remove_friend(uuid) from public, anon;
grant execute on function public.remove_friend(uuid) to authenticated;

-- Perfil público: + cuántas felicitaciones ha recibido.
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
    'congrats', (
      select count(*)::int from public.notifications n
       where n.user_id = p.id and n.kind = 'congrats'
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
    'can_befriend', public.is_real_account(p.id)
  )
  from public.profiles p
  where p.id = p_user;
$$;
revoke all on function public.get_public_profile(uuid) from public, anon;
grant execute on function public.get_public_profile(uuid) to authenticated;

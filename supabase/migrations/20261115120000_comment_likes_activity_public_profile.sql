-- Comunidad (nov. 2026): «me gusta» en los comentarios, lista de actividad
-- (quién dio me gusta / quién respondió) y perfil público mínimo.
-- Todo idempotente (ver CLAUDE.md).

-- ── A quién se responde ──────────────────────────────────────────────────
-- `parent_id` es siempre el comentario de primer nivel (el hilo). Al responder
-- a una RESPUESTA, `reply_to_id` guarda cuál: sin él solo se podía avisar al
-- dueño del hilo y no a la persona a la que de verdad se contesta.
alter table public.community_post_comments
  add column if not exists reply_to_id uuid
    references public.community_post_comments(id) on delete set null;

-- ── Me gusta en comentarios ──────────────────────────────────────────────
create table if not exists public.community_comment_likes (
  comment_id uuid not null references public.community_post_comments(id) on delete cascade,
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);
create index if not exists community_comment_likes_post_idx
  on public.community_comment_likes(post_id);

alter table public.community_comment_likes enable row level security;

drop policy if exists "Anyone can read comment likes" on public.community_comment_likes;
create policy "Anyone can read comment likes" on public.community_comment_likes
  for select using (true);

-- Solo cuentas reales (como reaccionar y comentar): un invitado no da me gusta.
drop policy if exists "Users add own comment likes" on public.community_comment_likes;
create policy "Users add own comment likes" on public.community_comment_likes
  for insert with check (
    auth.uid() = user_id
    and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
  );

drop policy if exists "Users remove own comment likes" on public.community_comment_likes;
create policy "Users remove own comment likes" on public.community_comment_likes
  for delete using (auth.uid() = user_id);

grant select on public.community_comment_likes to anon, authenticated;
grant insert, delete on public.community_comment_likes to authenticated;

-- El post del me gusta es SIEMPRE el del comentario (no lo que mande el cliente).
create or replace function public.community_comment_like_set_post()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select c.post_id into new.post_id
    from public.community_post_comments c
   where c.id = new.comment_id;
  if new.post_id is null then
    raise exception 'comment not found';
  end if;
  return new;
end;
$$;

drop trigger if exists community_comment_like_set_post on public.community_comment_likes;
create trigger community_comment_like_set_post
  before insert on public.community_comment_likes
  for each row execute function public.community_comment_like_set_post();

-- ── Actividad (avisos dentro de la app) ──────────────────────────────────
-- Una fila por «a X le gustó tu comentario» / «X te respondió». Las crean
-- los disparadores de abajo; los clientes solo leen las suyas.
-- `comment_id`: en un me gusta, el comentario que gustó; en una respuesta, la
-- respuesta nueva (es lo que se muestra y adonde lleva el aviso).
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('comment_like', 'comment_reply')),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  comment_id uuid not null references public.community_post_comments(id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (user_id, actor_id, kind, comment_id)
);
create index if not exists notifications_user_idx
  on public.notifications(user_id, created_at desc);
create index if not exists notifications_unread_idx
  on public.notifications(user_id) where read_at is null;

alter table public.notifications enable row level security;

drop policy if exists "Users read own notifications" on public.notifications;
create policy "Users read own notifications" on public.notifications
  for select using (auth.uid() = user_id);

grant select on public.notifications to authenticated;

-- Marcar todo como visto (al abrir la lista).
create or replace function public.mark_notifications_read()
returns void
language sql
security definer
set search_path = public
as $$
  update public.notifications
     set read_at = now()
   where user_id = auth.uid() and read_at is null;
$$;
revoke all on function public.mark_notifications_read() from public, anon;
grant execute on function public.mark_notifications_read() to authenticated;

-- Me gusta → aviso al autor del comentario (nunca a uno mismo).
create or replace function public.notify_comment_like()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author uuid;
begin
  select c.user_id into v_author
    from public.community_post_comments c
   where c.id = new.comment_id;
  if v_author is not null and v_author <> new.user_id then
    insert into public.notifications (user_id, actor_id, kind, post_id, comment_id)
    values (v_author, new.user_id, 'comment_like', new.post_id, new.comment_id)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists notify_comment_like on public.community_comment_likes;
create trigger notify_comment_like
  after insert on public.community_comment_likes
  for each row execute function public.notify_comment_like();

-- Quitar el me gusta retira su aviso (como en cualquier red: no queda un
-- «le gustó» de algo que ya no le gusta).
create or replace function public.unnotify_comment_like()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.notifications
   where kind = 'comment_like'
     and actor_id = old.user_id
     and comment_id = old.comment_id;
  return old;
end;
$$;

drop trigger if exists unnotify_comment_like on public.community_comment_likes;
create trigger unnotify_comment_like
  after delete on public.community_comment_likes
  for each row execute function public.unnotify_comment_like();

-- Respuesta → aviso a quien se contesta y al dueño del hilo (sin repetir y
-- nunca a uno mismo).
create or replace function public.notify_comment_reply()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.parent_id is null and new.reply_to_id is null then
    return new;
  end if;
  insert into public.notifications (user_id, actor_id, kind, post_id, comment_id)
  select distinct c.user_id, new.user_id, 'comment_reply', new.post_id, new.id
    from public.community_post_comments c
   where c.id in (new.parent_id, new.reply_to_id)
     and c.post_id = new.post_id
     and c.user_id <> new.user_id
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists notify_comment_reply on public.community_post_comments;
create trigger notify_comment_reply
  after insert on public.community_post_comments
  for each row execute function public.notify_comment_reply();

-- ── Perfil público mínimo ────────────────────────────────────────────────
-- Lo que otra persona ve al tocar un nombre en los comentarios: nombre, foto,
-- desde cuándo está y —solo si su dueño lo activa— su racha. Nada más sale de
-- aquí (ni correo, ni lecturas, ni notas).
alter table public.profiles
  add column if not exists show_streak boolean not null default false;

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
    'comments', (
      select count(*) from public.community_post_comments c where c.user_id = p.id
    ),
    -- Racha viva: la guardada solo vale si se leyó ayer o después (con un día
    -- de margen por los husos horarios); si no, no se muestra.
    'streak', case
      when p.show_streak then (
        select s.current_streak
          from public.streaks s
         where s.user_id = p.id
           and s.current_streak > 0
           and s.last_active_date >= (now() at time zone 'utc')::date - 2
      )
    end
  )
  from public.profiles p
  where p.id = p_user;
$$;
revoke all on function public.get_public_profile(uuid) from public, anon;
grant execute on function public.get_public_profile(uuid) to authenticated;

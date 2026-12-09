-- «Ocultar de Contenido» (nov. 2026): un devocional puede quedarse fuera de
-- Contenido sin borrarlo (borrar se lleva sus comentarios, reacciones y
-- guardados). Antes el panel ocultaba la publicación a mano, pero el job de
-- cada hora (`publish_due_devotional_posts`) la volvía a publicar: ahora el
-- trigger y el job respetan esta marca. No afecta al Inicio ni a la lectura
-- del devocional por su enlace (Guardados, notificaciones).

alter table public.devotionals
  add column if not exists hidden_in_community boolean not null default false;

create or replace function public.sync_devotional_to_community()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  is_live boolean;
begin
  -- Ya emitido (fecha ≤ hoy, aunque el panel lo tenga archivado) o publicado
  -- sin fecha, y no ocultado a propósito. Con fecha futura el post queda en
  -- borrador: lo libera el job cuando llega el día.
  is_live := not coalesce(new.hidden_in_community, false) and (
    (new.published_date is not null and new.published_date <= public.manantial_today())
    or (new.is_published and new.published_date is null)
  );
  if new.is_published or new.published_date is not null then
    insert into public.community_posts (type, title, body, devotional_id, folder_id, is_published, created_at, updated_at)
    values (
      'devocional', new.title, new.content, new.id,
      (select id from public.community_folders where slug = 'devocionales'),
      is_live, now(), now()
    )
    on conflict (devotional_id) do update set
      title = excluded.title,
      body = excluded.body,
      is_published = excluded.is_published,
      updated_at = now();
  else
    -- Borrador puro (sin fecha y sin publicar): fuera del feed.
    update public.community_posts
    set is_published = false, updated_at = now()
    where devotional_id = new.id and is_published;
  end if;
  return new;
end;
$$;

create or replace function public.publish_due_devotional_posts()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  published_count integer;
begin
  update public.community_posts p
  set is_published = true, updated_at = now()
  from public.devotionals d
  where p.devotional_id = d.id
    and not p.is_published
    and not d.hidden_in_community
    and d.published_date is not null
    and d.published_date <= public.manantial_today();
  get diagnostics published_count = row_count;
  return published_count;
end;
$$;

revoke execute on function public.publish_due_devotional_posts() from public, anon, authenticated;

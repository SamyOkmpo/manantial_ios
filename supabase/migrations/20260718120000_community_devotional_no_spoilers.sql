-- Comunidad y devocionales programados: sin spoilers y con historial.
--
-- Problema 1: el trigger de sincronización publicaba el post de comunidad en
-- cuanto devotionals.is_published era true — y programar un devocional lo
-- marca publicado con fecha futura, así que el devocional completo aparecía
-- en Comunidad días antes de su fecha (spoiler).
--
-- Problema 2: con el panel de "solo un devocional Publicado a la vez", los
-- devocionales ya emitidos quedan archivados (is_published = false pero
-- conservan su fecha). El trigger viejo despublicaba su post de comunidad y
-- la política de lectura pública los volvía ilegibles (favoritos y
-- /devocional/$id rotos). La Comunidad debe ser la biblioteca histórica:
-- "visible" = ya salió (fecha ≤ hoy) o está publicado sin fecha.

-- "Hoy" del servidor para liberar contenido. La app muestra el devocional
-- del día según el reloj local de cada usuario; esta función solo decide en
-- qué momento se libera el post de comunidad y la lectura pública.
-- Cambiar el huso aquí si la congregación vive en otro.
create or replace function public.manantial_today()
returns date
language sql
stable
set search_path = public
as $$
  select (now() at time zone 'America/Bogota')::date
$$;

-- ── Trigger de sincronización devocional → comunidad ─────────────────────────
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
  -- sin fecha. Un devocional con fecha futura mantiene su post en borrador:
  -- lo libera el job pg_cron cuando llega el día.
  is_live := (new.published_date is not null and new.published_date <= public.manantial_today())
             or (new.is_published and new.published_date is null);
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

-- ── Job que libera los posts cuyo día llegó ──────────────────────────────────
-- El trigger solo corre cuando el admin toca la fila del devocional; a
-- medianoche nadie la toca, así que el pase de "Programado" a visible en
-- Comunidad lo hace este job (cada hora, a los 5 minutos — barato: un UPDATE
-- sobre una tabla pequeña, casi siempre sin filas).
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
    and d.published_date is not null
    and d.published_date <= public.manantial_today();
  get diagnostics published_count = row_count;
  return published_count;
end;
$$;

revoke execute on function public.publish_due_devotional_posts() from public, anon, authenticated;

create extension if not exists pg_cron;

-- cron.schedule con el mismo nombre sobreescribe el job existente, así que
-- re-aplicar esta migración es seguro.
select cron.schedule(
  'manantial-publish-due-devotionals',
  '5 * * * *',
  'select public.publish_due_devotional_posts();'
);

-- ── Lectura pública de devocionales: publicado O ya emitido ──────────────────
-- Los archivados conservan su fecha como historial y deben seguir legibles
-- (favoritos, /devocional/$id). Los programados a futuro siguen sin exponerse
-- por fecha; el flujo del panel los mantiene is_published = true (necesario
-- para que la portada los tome el día que corresponde), igual que antes.
drop policy if exists "Public can read published devotionals" on public.devotionals;
create policy "Public can read published devotionals" on public.devotionals
  for select using (
    is_published = true
    or (published_date is not null and published_date <= public.manantial_today())
  );

-- ── Reparación de datos ──────────────────────────────────────────────────────
-- Retira de Comunidad los spoilers ya sincronizados (posts publicados de
-- devocionales con fecha futura)…
update public.community_posts p
set is_published = false, updated_at = now()
from public.devotionals d
where p.devotional_id = d.id
  and p.is_published
  and d.published_date is not null
  and d.published_date > public.manantial_today();

-- …y restaura el historial: posts despublicados de devocionales ya emitidos.
select public.publish_due_devotional_posts();

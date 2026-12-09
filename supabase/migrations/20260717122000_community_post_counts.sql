-- community_post_counts: conteo de reacciones y comentarios por post.
--
-- La página de Comunidad descargaba TODAS las filas de
-- community_post_reactions y community_post_comments solo para contarlas en
-- el cliente — egress que crece con cada reacción/comentario. Esta vista
-- devuelve una fila (post_id, reactions, comments) por post publicado.
--
-- security_invoker: las tablas base ya son legibles por cualquiera (políticas
-- "Anyone can read"), así que la vista no amplía ningún acceso; solo agrega.

create or replace view public.community_post_counts
with (security_invoker = on)
as
select
  p.id as post_id,
  (select count(*) from public.community_post_reactions r where r.post_id = p.id)::int
    as reactions,
  (select count(*) from public.community_post_comments c where c.post_id = p.id)::int
    as comments
from public.community_posts p;

grant select on public.community_post_counts to anon, authenticated;

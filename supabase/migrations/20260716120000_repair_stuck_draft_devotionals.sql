-- El botón de despublicar en el admin (src/routes/admin/devocionales.tsx) sólo
-- tocaba is_published sin limpiar published_date, así que un devocional
-- despublicado que ya tenía fecha programada quedaba en Borrador para
-- siempre: la web pública exige is_published = true y nada volvía a
-- coordinar los dos campos hasta guardarlo a mano desde el editor.
-- Ahora el toggle limpia published_date al despublicar (ver el componente),
-- así que este UPDATE es un repaso único de filas que ya quedaron atascadas
-- por el bug anterior. Es idempotente: sólo toca filas que están en el
-- estado roto, así que correrlo de nuevo no hace nada.
UPDATE public.devotionals
SET published_date = NULL,
    updated_at = NOW()
WHERE is_published = false
  AND published_date IS NOT NULL;

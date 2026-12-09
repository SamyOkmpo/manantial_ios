-- Oración del devocional: sección opcional que se muestra al final de la
-- página de lectura (/devocional/:id) y se edita desde el panel de admin.
ALTER TABLE public.devotionals
  ADD COLUMN IF NOT EXISTS prayer TEXT;

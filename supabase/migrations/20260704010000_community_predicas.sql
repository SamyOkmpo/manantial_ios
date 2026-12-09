-- Agrega "predica" como tipo de contenido de Comunidad, para videos de prédicas
-- (YouTube, etc.) usando el mismo reproductor embebido que ya existe para música.

ALTER TABLE public.community_posts DROP CONSTRAINT community_posts_type_check;
ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_type_check
  CHECK (type IN ('anuncio', 'devocional', 'plan', 'musica', 'predica', 'general'));

INSERT INTO public.community_folders (name, icon, slug, sort_order) VALUES
  ('Prédicas', '🎤', 'predicas', 4)
ON CONFLICT (slug) DO NOTHING;

UPDATE public.community_folders SET sort_order = 5 WHERE slug = 'general';

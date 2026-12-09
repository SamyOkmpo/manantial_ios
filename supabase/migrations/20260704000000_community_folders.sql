-- Comunidad pasa de ser un feed cronológico a una biblioteca navegable por carpetas
-- (anidables) para devocionales, planes, música y demás recursos. Cada post ahora
-- puede vivir dentro de una carpeta, y la música puede llevar un enlace embebible
-- (YouTube, Spotify, SoundCloud) además del texto.

CREATE TABLE IF NOT EXISTS public.community_folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id UUID REFERENCES public.community_folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '📁',
  slug TEXT UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.community_folders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read folders" ON public.community_folders FOR SELECT USING (true);
CREATE POLICY "Admins manage folders" ON public.community_folders USING (
  EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

CREATE INDEX community_folders_parent_idx ON public.community_folders(parent_id, sort_order);

ALTER TABLE public.community_posts ADD COLUMN IF NOT EXISTS folder_id UUID REFERENCES public.community_folders(id) ON DELETE SET NULL;
ALTER TABLE public.community_posts ADD COLUMN IF NOT EXISTS media_url TEXT;

CREATE INDEX community_posts_folder_idx ON public.community_posts(folder_id);

-- Carpetas raíz por defecto, una por tipo existente, para que el contenido ya
-- publicado aparezca organizado sin intervención manual.
INSERT INTO public.community_folders (name, icon, slug, sort_order) VALUES
  ('Anuncios', '📣', 'anuncios', 0),
  ('Devocionales', '📖', 'devocionales', 1),
  ('Planes de lectura', '🗺️', 'planes', 2),
  ('Música', '🎵', 'musica', 3),
  ('General', '👥', 'general', 4)
ON CONFLICT (slug) DO NOTHING;

UPDATE public.community_posts SET folder_id = (SELECT id FROM public.community_folders WHERE slug = community_posts.type)
WHERE folder_id IS NULL;

-- Los devocionales y planes recién sincronizados caen en su carpeta raíz por
-- defecto; si el admin ya los movió a una subcarpeta, una resincronización
-- (ON CONFLICT DO UPDATE) no la pisa porque folder_id no está en el SET.
CREATE OR REPLACE FUNCTION public.sync_devotional_to_community()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.is_published THEN
    INSERT INTO public.community_posts (type, title, body, devotional_id, folder_id, is_published, created_at, updated_at)
    VALUES (
      'devocional', NEW.title, NEW.content, NEW.id,
      (SELECT id FROM public.community_folders WHERE slug = 'devocionales'),
      true, NOW(), NOW()
    )
    ON CONFLICT (devotional_id) DO UPDATE SET
      title = EXCLUDED.title,
      body = EXCLUDED.body,
      is_published = true,
      updated_at = NOW();
  ELSE
    UPDATE public.community_posts SET is_published = false, updated_at = NOW() WHERE devotional_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_plan_to_community()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.is_active THEN
    INSERT INTO public.community_posts (type, title, body, plan_id, folder_id, is_published, created_at, updated_at)
    VALUES (
      'plan', NEW.title,
      COALESCE(NULLIF(NEW.description, ''), 'Plan de lectura de ' || NEW.duration_days || ' días.'),
      NEW.id,
      (SELECT id FROM public.community_folders WHERE slug = 'planes'),
      true, NOW(), NOW()
    )
    ON CONFLICT (plan_id) DO UPDATE SET
      title = EXCLUDED.title,
      body = EXCLUDED.body,
      is_published = true,
      updated_at = NOW();
  ELSE
    UPDATE public.community_posts SET is_published = false, updated_at = NOW() WHERE plan_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

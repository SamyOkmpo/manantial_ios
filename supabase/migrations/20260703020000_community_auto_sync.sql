-- Auto-sincroniza devocionales y planes de lectura hacia la Comunidad: al publicar/activar
-- uno, aparece automáticamente como post; al despublicarlo, desaparece del feed.

-- Permitir upsert por devotional_id / plan_id, y que borrar el origen borre el post enlazado
-- (antes era ON DELETE SET NULL, lo que dejaba posts huérfanos apuntando a nada).
ALTER TABLE public.community_posts DROP CONSTRAINT community_posts_devotional_id_fkey;
ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_devotional_id_fkey
  FOREIGN KEY (devotional_id) REFERENCES public.devotionals(id) ON DELETE CASCADE;

ALTER TABLE public.community_posts DROP CONSTRAINT community_posts_plan_id_fkey;
ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_plan_id_fkey
  FOREIGN KEY (plan_id) REFERENCES public.reading_plans(id) ON DELETE CASCADE;

ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_devotional_id_key UNIQUE (devotional_id);
ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_plan_id_key UNIQUE (plan_id);

-- Devocionales → Comunidad
CREATE OR REPLACE FUNCTION public.sync_devotional_to_community()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.is_published THEN
    INSERT INTO public.community_posts (type, title, body, devotional_id, is_published, created_at, updated_at)
    VALUES ('devocional', NEW.title, NEW.content, NEW.id, true, NOW(), NOW())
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

DROP TRIGGER IF EXISTS on_devotional_publish ON public.devotionals;
CREATE TRIGGER on_devotional_publish
  AFTER INSERT OR UPDATE ON public.devotionals
  FOR EACH ROW EXECUTE FUNCTION public.sync_devotional_to_community();

-- Planes de lectura → Comunidad
CREATE OR REPLACE FUNCTION public.sync_plan_to_community()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.is_active THEN
    INSERT INTO public.community_posts (type, title, body, plan_id, is_published, created_at, updated_at)
    VALUES (
      'plan', NEW.title,
      COALESCE(NULLIF(NEW.description, ''), 'Plan de lectura de ' || NEW.duration_days || ' días.'),
      NEW.id, true, NOW(), NOW()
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

DROP TRIGGER IF EXISTS on_plan_activate ON public.reading_plans;
CREATE TRIGGER on_plan_activate
  AFTER INSERT OR UPDATE ON public.reading_plans
  FOR EACH ROW EXECUTE FUNCTION public.sync_plan_to_community();

-- Backfill de lo que ya estaba publicado/activo antes de que existiera esta sincronización.
INSERT INTO public.community_posts (type, title, body, devotional_id, is_published)
SELECT 'devocional', title, content, id, true
FROM public.devotionals
WHERE is_published = true
ON CONFLICT (devotional_id) DO NOTHING;

INSERT INTO public.community_posts (type, title, body, plan_id, is_published)
SELECT 'plan', title, COALESCE(NULLIF(description, ''), 'Plan de lectura de ' || duration_days || ' días.'), id, true
FROM public.reading_plans
WHERE is_active = true
ON CONFLICT (plan_id) DO NOTHING;

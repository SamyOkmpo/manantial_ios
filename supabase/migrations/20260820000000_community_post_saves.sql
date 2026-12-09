-- Guardar publicaciones de la sección "Contenido" (música, planes, prédicas…).
-- Cada usuario guarda las suyas y solo ve las suyas (a diferencia de las
-- reacciones, que son públicas para poder contarlas). Idempotente.

CREATE TABLE IF NOT EXISTS public.community_post_saves (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS community_post_saves_user_idx
  ON public.community_post_saves (user_id, created_at DESC);

ALTER TABLE public.community_post_saves ENABLE ROW LEVEL SECURITY;

-- Solo el dueño lee/gestiona sus guardados (USING cubre SELECT/DELETE).
DROP POLICY IF EXISTS "Users manage own saves" ON public.community_post_saves;
CREATE POLICY "Users manage own saves" ON public.community_post_saves
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

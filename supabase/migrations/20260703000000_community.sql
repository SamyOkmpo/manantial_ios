-- Comunidad: posts oficiales (devocionales, planes, música, anuncios) que Manantial
-- comparte, con reacciones y comentarios (con respuestas anidadas) de los usuarios.

-- Permite que cualquier usuario autenticado vea el nombre/avatar de otros perfiles
-- (necesario para mostrar autor en comentarios). Los campos expuestos no son sensibles;
-- el email y demás datos de cuenta siguen viviendo solo en auth.users.
CREATE POLICY "profiles_select_authenticated" ON public.profiles
  FOR SELECT USING (auth.uid() IS NOT NULL);

-- Posts de comunidad, publicados por Manantial (admin). Puede enlazar opcionalmente
-- a un devocional o plan de lectura ya existente.
CREATE TABLE IF NOT EXISTS public.community_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL DEFAULT 'anuncio' CHECK (type IN ('anuncio', 'devocional', 'plan', 'musica', 'general')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  devotional_id UUID REFERENCES public.devotionals(id) ON DELETE SET NULL,
  plan_id UUID REFERENCES public.reading_plans(id) ON DELETE SET NULL,
  image_url TEXT,
  is_published BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.community_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public can read published community posts" ON public.community_posts FOR SELECT USING (is_published = true);
CREATE POLICY "Admins can do everything on community posts" ON public.community_posts USING (
  EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

CREATE INDEX community_posts_published_idx ON public.community_posts(is_published, created_at DESC);

-- Reacciones — una por usuario por post (toggle simple, sin variantes de emoji por ahora).
-- user_id referencia a profiles (no auth.users directamente) para que PostgREST pueda
-- resolver el join "profiles(display_name, avatar_url)" al pedir el nombre del autor.
CREATE TABLE IF NOT EXISTS public.community_post_reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, user_id)
);

ALTER TABLE public.community_post_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read reactions" ON public.community_post_reactions FOR SELECT USING (true);
CREATE POLICY "Users manage own reactions" ON public.community_post_reactions FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Comentarios — con parent_id para permitir respuestas y que los usuarios hablen entre sí
-- dentro del contexto de un post oficial.
CREATE TABLE IF NOT EXISTS public.community_post_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES public.community_post_comments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(trim(body)) > 0 AND char_length(body) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.community_post_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read comments" ON public.community_post_comments FOR SELECT USING (true);
CREATE POLICY "Users insert own comments" ON public.community_post_comments FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own comments" ON public.community_post_comments FOR DELETE USING (auth.uid() = user_id);
CREATE POLICY "Admins moderate comments" ON public.community_post_comments FOR DELETE USING (
  EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

CREATE INDEX community_post_comments_post_idx ON public.community_post_comments(post_id, created_at ASC);

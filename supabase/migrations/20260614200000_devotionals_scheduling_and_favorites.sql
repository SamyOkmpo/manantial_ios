-- Scheduled daily devotionals: admin assigns which devotional shows on a given date
CREATE TABLE IF NOT EXISTS public.scheduled_daily_devotionals (
  id             UUID  PRIMARY KEY DEFAULT gen_random_uuid(),
  scheduled_date DATE  NOT NULL UNIQUE,
  devotional_id  UUID  NOT NULL REFERENCES public.devotionals(id) ON DELETE CASCADE,
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.scheduled_daily_devotionals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public can read scheduled devotionals"
  ON public.scheduled_daily_devotionals FOR SELECT
  TO public USING (true);

CREATE POLICY "Admins can manage scheduled devotionals"
  ON public.scheduled_daily_devotionals FOR ALL
  TO authenticated
  USING  (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));

-- User-favorited devotionals
CREATE TABLE IF NOT EXISTS public.favorite_devotionals (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  devotional_id UUID NOT NULL REFERENCES public.devotionals(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, devotional_id)
);

ALTER TABLE public.favorite_devotionals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own favorited devotionals"
  ON public.favorite_devotionals FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own favorited devotionals"
  ON public.favorite_devotionals FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own favorited devotionals"
  ON public.favorite_devotionals FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

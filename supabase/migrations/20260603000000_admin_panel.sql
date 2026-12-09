-- Add role to profiles
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user';

-- Devotionals table
CREATE TABLE IF NOT EXISTS public.devotionals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  scripture_ref TEXT NOT NULL,
  scripture_text TEXT,
  author_name TEXT NOT NULL DEFAULT 'Manantial',
  category TEXT NOT NULL DEFAULT 'general',
  published_date DATE,
  is_published BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.devotionals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public can read published devotionals" ON public.devotionals FOR SELECT USING (is_published = true);
CREATE POLICY "Admins can do everything on devotionals" ON public.devotionals USING (
  EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

-- Reading plans
CREATE TABLE IF NOT EXISTS public.reading_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  cover_emoji TEXT DEFAULT '📖',
  duration_days INTEGER NOT NULL DEFAULT 30,
  category TEXT NOT NULL DEFAULT 'general',
  difficulty TEXT NOT NULL DEFAULT 'principiante',
  is_active BOOLEAN NOT NULL DEFAULT false,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.reading_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public can read active plans" ON public.reading_plans FOR SELECT USING (is_active = true);
CREATE POLICY "Admins can do everything on plans" ON public.reading_plans USING (
  EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

-- Reading plan days
CREATE TABLE IF NOT EXISTS public.reading_plan_days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES public.reading_plans(id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  passages TEXT NOT NULL,
  reflection_prompt TEXT,
  UNIQUE(plan_id, day_number)
);

ALTER TABLE public.reading_plan_days ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public select plan days" ON public.reading_plan_days FOR SELECT USING (true);
CREATE POLICY "Admins manage plan days" ON public.reading_plan_days USING (
  EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

-- User plan enrollments
CREATE TABLE IF NOT EXISTS public.user_plan_enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  plan_id UUID NOT NULL REFERENCES public.reading_plans(id) ON DELETE CASCADE,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  current_day INTEGER NOT NULL DEFAULT 1,
  completed_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE(user_id, plan_id)
);

ALTER TABLE public.user_plan_enrollments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage own enrollments" ON public.user_plan_enrollments USING (auth.uid() = user_id);

-- The admin Analytics dashboard (src/routes/admin/analytics.tsx) queries
-- these tables with the logged-in admin's own browser session (RLS-bound),
-- not the service role. Every one of them only had a "select own row"
-- policy (auth.uid() = user_id), so every metric on that page — active
-- streaks, readers in the last 7 days, most-read chapters, etc. — was
-- silently scoped to the ADMIN'S OWN reading activity instead of the whole
-- user base. Mirrors the public.is_admin() bypass already granted on
-- profiles (see 20260614210000_admin_can_read_all_profiles.sql).
--
-- Admin-only SELECT, no insert/update/delete: analytics only reads.

drop policy if exists "streaks_select_admin" on public.streaks;
create policy "streaks_select_admin"
  on public.streaks for select
  using (public.is_admin());

drop policy if exists "rp_select_admin" on public.reading_progress;
create policy "rp_select_admin"
  on public.reading_progress for select
  using (public.is_admin());

drop policy if exists "user_achievements_select_admin" on public.user_achievements;
create policy "user_achievements_select_admin"
  on public.user_achievements for select
  using (public.is_admin());

drop policy if exists "push_subscriptions_select_admin" on public.push_subscriptions;
create policy "push_subscriptions_select_admin"
  on public.push_subscriptions for select
  using (public.is_admin());

drop policy if exists "fav_select_admin" on public.favorites;
create policy "fav_select_admin"
  on public.favorites for select
  using (public.is_admin());

drop policy if exists "notes_select_admin" on public.notes;
create policy "notes_select_admin"
  on public.notes for select
  using (public.is_admin());

drop policy if exists "hl_select_admin" on public.highlights;
create policy "hl_select_admin"
  on public.highlights for select
  using (public.is_admin());

drop policy if exists "favorite_devotionals_select_admin" on public.favorite_devotionals;
create policy "favorite_devotionals_select_admin"
  on public.favorite_devotionals for select
  using (public.is_admin());

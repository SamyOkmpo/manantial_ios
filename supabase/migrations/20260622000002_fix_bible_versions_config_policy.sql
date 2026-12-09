-- Fix the admin write policy: profiles table uses role = 'admin', not is_admin
drop policy if exists "Admin write bible_versions_config" on bible_versions_config;

create policy "Admin write bible_versions_config"
  on bible_versions_config for all using (
    exists (select 1 from profiles where id = auth.uid() and role = 'admin')
  );

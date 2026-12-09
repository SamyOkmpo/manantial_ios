-- Storage bucket for admin-uploaded app assets (icons, OG images, etc.)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'app-assets',
  'app-assets',
  true,
  2097152, -- 2 MB
  array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
)
on conflict (id) do nothing;

-- Admins can upload/delete
create policy "admins_upload" on storage.objects
  for insert
  with check (
    bucket_id = 'app-assets'
    and exists (
      select 1 from profiles
      where id = auth.uid() and role = 'admin'
    )
  );

create policy "admins_delete" on storage.objects
  for delete
  using (
    bucket_id = 'app-assets'
    and exists (
      select 1 from profiles
      where id = auth.uid() and role = 'admin'
    )
  );

-- Anyone can read (bucket is public, but belt-and-suspenders)
create policy "public_read" on storage.objects
  for select
  using (bucket_id = 'app-assets');

-- Storage bucket for user avatars

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'Avatars',
  'Avatars',
  true,
  2097152, -- 2 MB
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do nothing;

-- Each user can upload/update only their own avatar (path must start with their user id)
create policy "avatars_insert" on storage.objects
  for insert
  with check (
    bucket_id = 'Avatars'
    and auth.uid()::text = split_part(name, '/', 1)
  );

create policy "avatars_update" on storage.objects
  for update
  using (
    bucket_id = 'Avatars'
    and auth.uid()::text = split_part(name, '/', 1)
  );

create policy "avatars_delete" on storage.objects
  for delete
  using (
    bucket_id = 'Avatars'
    and auth.uid()::text = split_part(name, '/', 1)
  );

-- Anyone can read (bucket is public)
create policy "avatars_read" on storage.objects
  for select
  using (bucket_id = 'Avatars');

-- Storage bucket for reader font files uploaded by admins
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'reader-fonts',
  'reader-fonts',
  true,
  5242880, -- 5 MB
  array['font/woff2', 'font/woff', 'font/ttf', 'font/otf', 'application/font-woff', 'application/x-font-ttf', 'application/octet-stream']
)
on conflict (id) do nothing;

create policy "admins_upload_fonts" on storage.objects
  for insert
  with check (
    bucket_id = 'reader-fonts'
    and exists (select 1 from profiles where id = auth.uid() and role = 'admin')
  );

create policy "admins_delete_fonts" on storage.objects
  for delete
  using (
    bucket_id = 'reader-fonts'
    and exists (select 1 from profiles where id = auth.uid() and role = 'admin')
  );

create policy "public_read_fonts" on storage.objects
  for select
  using (bucket_id = 'reader-fonts');

-- Change data_url column to storage_url in reader_custom_fonts
alter table public.reader_custom_fonts
  add column if not exists storage_url text;

-- Migrate existing rows if any (data_url → storage_url left null, those rows won't render)
alter table public.reader_custom_fonts
  drop column if exists data_url;

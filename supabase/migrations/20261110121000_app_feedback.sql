-- Perfil → «Enviar una sugerencia» (nov. 2026). Cualquiera puede escribir
-- (también sin cuenta); solo los admins leen y borran (admin → Sugerencias).
-- Idempotente.

create table if not exists public.app_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  message text not null,
  contact text,
  app_version text,
  created_at timestamptz not null default now(),
  constraint app_feedback_message_len check (char_length(message) between 3 and 2000),
  constraint app_feedback_contact_len check (contact is null or char_length(contact) <= 200)
);

create index if not exists app_feedback_created_idx on public.app_feedback (created_at desc);

alter table public.app_feedback enable row level security;

drop policy if exists "app_feedback_insert_any" on public.app_feedback;
create policy "app_feedback_insert_any"
  on public.app_feedback for insert
  to anon, authenticated
  with check (user_id is null or user_id = auth.uid());

drop policy if exists "app_feedback_admin_select" on public.app_feedback;
create policy "app_feedback_admin_select"
  on public.app_feedback for select
  using (exists (select 1 from public.profiles where id = auth.uid() and role = 'admin'));

drop policy if exists "app_feedback_admin_delete" on public.app_feedback;
create policy "app_feedback_admin_delete"
  on public.app_feedback for delete
  using (exists (select 1 from public.profiles where id = auth.uid() and role = 'admin'));

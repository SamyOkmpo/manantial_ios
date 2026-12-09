-- Notas libres y reflexiones del devocional (dic. 2026).
-- Hasta ahora toda nota colgaba de un versículo (book/chapter obligatorios).
-- Ahora también hay:
--   · notas LIBRES (Guardados → Notas → «Nueva nota»): sin libro ni capítulo,
--     con un título opcional;
--   · «Mi reflexión» al final de un devocional: devotional_id apunta a él y
--     `reference` guarda su título (si el devocional se borra, la nota se
--     queda como libre con ese título).
-- Idempotente: se puede volver a aplicar sin error.

alter table public.notes alter column book drop not null;
alter table public.notes alter column chapter drop not null;
alter table public.notes alter column reference drop not null;

alter table public.notes add column if not exists title text;
alter table public.notes
  add column if not exists devotional_id uuid references public.devotionals(id) on delete set null;

create index if not exists notes_user_devotional_idx
  on public.notes (user_id, devotional_id)
  where devotional_id is not null;

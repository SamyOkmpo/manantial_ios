-- La notificación diaria debe mostrar el versículo en la MISMA versión de
-- Biblia que el usuario usa en la app (p. ej. NBLA), no siempre en la versión
-- por defecto. Se captura al activar el recordatorio y se sincroniza cuando
-- el usuario cambia de versión en el lector/perfil.
alter table public.push_subscriptions
  add column if not exists bible_version text not null default 'vbl';

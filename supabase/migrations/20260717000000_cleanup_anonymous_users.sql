-- Limpieza automática de usuarios invitados (auth anónimo) abandonados.
--
-- Cada "Entrar como invitado" crea un usuario real en auth.users
-- (is_anonymous = true) y el trigger handle_new_user le crea perfil y racha.
-- Los invitados que nunca vuelven se acumulan como usuarios "Sin nombre" en
-- el panel de admin.
--
-- Se borra un invitado solo cuando TODO esto se cumple:
--   · la cuenta tiene más de 30 días,
--   · ninguna sesión suya se ha refrescado en 30 días (un invitado activo
--     mantiene su sesión viva sin volver a "iniciar sesión", así que
--     last_sign_in_at por sí solo no sirve como señal de actividad),
--   · su racha no registra lectura en los últimos 30 días.
-- El borrado cascada a profiles, streaks, favorites, notes, etc. (todas las
-- FK usan on delete cascade). Un invitado que se convirtió en cuenta real
-- deja de ser anónimo (is_anonymous = false), así que nunca se toca.

create extension if not exists pg_cron;

create or replace function public.cleanup_anonymous_users()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer;
begin
  delete from auth.users u
  where u.is_anonymous is true
    and u.created_at < now() - interval '30 days'
    and not exists (
      select 1
      from auth.sessions s
      where s.user_id = u.id
        and coalesce(s.refreshed_at, s.created_at) > now() - interval '30 days'
    )
    and not exists (
      select 1
      from public.streaks st
      where st.user_id = u.id
        and st.last_active_date > current_date - 30
    );
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke execute on function public.cleanup_anonymous_users() from public, anon, authenticated;

-- cron.schedule con el mismo nombre sobreescribe el job existente, así que
-- re-aplicar esta migración es seguro.
select cron.schedule(
  'manantial-cleanup-anonymous-users',
  '30 4 * * *', -- diario a las 04:30 UTC
  'select public.cleanup_anonymous_users();'
);

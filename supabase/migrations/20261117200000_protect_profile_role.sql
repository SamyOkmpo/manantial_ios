-- SEGURIDAD (nov. 2026): nadie puede darse a sí mismo el permiso de
-- administrador.
--
-- La política «profiles_update_own» deja a cada usuario editar SU fila de
-- perfil (nombre, foto…) sin limitar columnas, y `role` vive en esa misma
-- fila: desde la consola del navegador cualquiera (incluso un invitado) podía
-- hacer `update profiles set role = 'admin'` sobre su propio id y quedar como
-- administrador con todos los permisos del panel. Lo mismo al insertar.
--
-- Este disparador solo deja cambiar `role` a un administrador o al servidor
-- (clave de servicio, SQL Editor, migraciones: sin usuario en la petición).
-- El panel ya lo hace por el servidor (`setAdminRole`), así que no cambia.

create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Sin usuario = servidor (service_role), SQL Editor o migración: permitido.
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.role, 'user') <> 'user' and not public.is_admin() then
      new.role := 'user';
    end if;
    return new;
  end if;
  if new.role is distinct from old.role and not public.is_admin() then
    raise exception 'No puedes cambiar el permiso de esta cuenta'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_profile_role() from public, anon, authenticated;

drop trigger if exists guard_profile_role on public.profiles;
create trigger guard_profile_role
  before insert or update on public.profiles
  for each row execute function public.guard_profile_role();

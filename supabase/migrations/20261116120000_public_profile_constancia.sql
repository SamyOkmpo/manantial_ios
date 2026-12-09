-- Perfil público más completo (nov. 2026): la CONSTANCIA es siempre pública
-- (racha, mejor racha, capítulos leídos y logros), sin interruptor: son
-- números de los que uno está orgulloso y no dicen QUÉ se lee ni cuándo.
-- Lo personal (lecturas, notas, subrayados, correo) sigue sin salir de aquí.

-- El interruptor «Mostrar mi racha» duró un día y ya no existe.
alter table public.profiles drop column if exists show_streak;

create or replace function public.get_public_profile(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', p.id,
    'display_name', p.display_name,
    'avatar_url', p.avatar_url,
    'created_at', p.created_at,
    -- Racha viva: la guardada solo vale si se leyó hace poco (margen para la
    -- gracia, el día de reposo y los husos horarios); si no, 0.
    'streak', coalesce((
      select s.current_streak
        from public.streaks s
       where s.user_id = p.id
         and s.last_active_date >= (now() at time zone 'utc')::date - 3
    ), 0),
    'longest_streak', coalesce((
      select s.longest_streak from public.streaks s where s.user_id = p.id
    ), 0),
    -- Capítulos distintos leídos (la misma cifra que muestra Constancia).
    'chapters', (
      select count(*) from public.reading_progress r where r.user_id = p.id
    ),
    'achievements', coalesce((
      select jsonb_agg(a.achievement_id order by a.unlocked_at desc)
        from public.user_achievements a
       where a.user_id = p.id
    ), '[]'::jsonb)
  )
  from public.profiles p
  where p.id = p_user;
$$;
revoke all on function public.get_public_profile(uuid) from public, anon;
grant execute on function public.get_public_profile(uuid) to authenticated;

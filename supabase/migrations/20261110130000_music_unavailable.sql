-- Canciones de la playlist que YouTube no deja reproducir aquí (nov. 2026).
-- Cuando el reproductor recibe el error 100 (video eliminado/privado) o 101/150
-- (su dueño no permite reproducirlo fuera de YouTube), lo apunta aquí. Desde
-- entonces se SALTA para todos (nadie más se topa con él) y el admin lo ve en
-- admin → Música, con enlace al video, para quitarlo de la playlist o volver a
-- probarlo (borrar la fila). Idempotente.

create table if not exists public.music_unavailable (
  video_id text primary key,
  title text,
  code integer,
  fail_count integer not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  constraint music_unavailable_video_id_check check (video_id ~ '^[A-Za-z0-9_-]{6,20}$'),
  constraint music_unavailable_title_len check (title is null or char_length(title) <= 200)
);

alter table public.music_unavailable enable row level security;

-- Todos leen (el reproductor salta estos videos); nadie escribe directo.
drop policy if exists "music_unavailable_read" on public.music_unavailable;
create policy "music_unavailable_read"
  on public.music_unavailable for select
  to anon, authenticated
  using (true);

drop policy if exists "music_unavailable_admin_delete" on public.music_unavailable;
create policy "music_unavailable_admin_delete"
  on public.music_unavailable for delete
  using (exists (select 1 from public.profiles where id = auth.uid() and role = 'admin'));

-- Anotar un fallo (también sin cuenta). Solo los códigos de YouTube que
-- significan «aquí no se puede»; otros errores (red, carga) no se apuntan.
create or replace function public.report_music_unavailable(
  p_video_id text,
  p_title text default null,
  p_code integer default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_video_id is null or p_video_id !~ '^[A-Za-z0-9_-]{6,20}$' then
    return;
  end if;
  if p_code is null or p_code not in (100, 101, 150) then
    return;
  end if;
  insert into public.music_unavailable (video_id, title, code)
  values (p_video_id, nullif(left(coalesce(p_title, ''), 200), ''), p_code)
  on conflict (video_id) do update
    set fail_count = public.music_unavailable.fail_count + 1,
        last_seen = now(),
        code = excluded.code,
        title = coalesce(excluded.title, public.music_unavailable.title);
end;
$$;

revoke all on function public.report_music_unavailable(text, text, integer) from public;
grant execute on function public.report_music_unavailable(text, text, integer) to anon, authenticated;

-- Semilla ÚNICA del contador de tiempo de lectura para el dueño de la app
-- (jhtrujillomonte@gmail.com). Como el tiempo de lectura no se medía antes de
-- la función, su contador arrancaría en cero pese a tener mucho leído; aquí se
-- estima a partir de los capítulos ya leídos (~3,5 min por capítulo) para que
-- parta de una base realista. De aquí en adelante se suma el tiempo REAL.
--
-- Solo afecta a esa cuenta; el resto de usuarios empieza en tiempo real (0).
-- greatest() lo hace idempotente y garantiza que nunca pise tiempo real ya
-- acumulado que fuera mayor que la estimación.

do $$
declare
  v_user_id uuid;
  v_chapters int;
  v_estimate bigint;
begin
  select id into v_user_id
    from auth.users
    where email = 'jhtrujillomonte@gmail.com'
    limit 1;
  if v_user_id is null then
    return; -- la cuenta no existe en este entorno (p. ej. preview): nada que hacer
  end if;

  select count(*) into v_chapters
    from public.reading_progress
    where user_id = v_user_id;

  v_estimate := v_chapters::bigint * 210; -- ~3,5 min por capítulo leído
  if v_estimate <= 0 then
    return;
  end if;

  insert into public.reading_time (user_id, total_seconds, updated_at)
    values (v_user_id, v_estimate, now())
  on conflict (user_id) do update
    set total_seconds = greatest(public.reading_time.total_seconds, excluded.total_seconds),
        updated_at = now();
end $$;

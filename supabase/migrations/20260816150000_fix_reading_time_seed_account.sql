-- Corrige la cuenta objetivo de la semilla de tiempo de lectura. La migración
-- previa (20260816140000) apuntó por error a jhtrujillomonte@gmail.com; la
-- cuenta real del usuario es samoka3009@gmail.com. Aquí se siembra la correcta
-- y se revierte la anterior SOLO si su total no supera su propia estimación
-- (es decir, nunca se borra tiempo real acumulado por encima de la semilla).

do $$
declare
  v_user_id uuid;
  v_chapters int;
  v_estimate bigint;
  v_wrong_id uuid;
  v_wrong_chapters int;
begin
  -- ── Cuenta correcta: sembrar estimación (~3,5 min por capítulo leído) ──
  select id into v_user_id
    from auth.users where email = 'samoka3009@gmail.com' limit 1;
  if v_user_id is not null then
    select count(*) into v_chapters
      from public.reading_progress where user_id = v_user_id;
    v_estimate := v_chapters::bigint * 210;
    if v_estimate > 0 then
      insert into public.reading_time (user_id, total_seconds, updated_at)
        values (v_user_id, v_estimate, now())
      on conflict (user_id) do update
        set total_seconds = greatest(reading_time.total_seconds, excluded.total_seconds),
            updated_at = now();
    end if;
  end if;

  -- ── Revertir la cuenta equivocada si solo contenía la semilla ──
  select id into v_wrong_id
    from auth.users where email = 'jhtrujillomonte@gmail.com' limit 1;
  if v_wrong_id is not null then
    select count(*) into v_wrong_chapters
      from public.reading_progress where user_id = v_wrong_id;
    delete from public.reading_time
      where user_id = v_wrong_id
        and total_seconds <= v_wrong_chapters::bigint * 210;
  end if;
end $$;

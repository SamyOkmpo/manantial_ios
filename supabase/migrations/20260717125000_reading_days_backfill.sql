-- Backfill de reading_days a partir de las rachas vigentes.
--
-- El calendario histórico perdió días porque la evidencia (read_at) se
-- sobreescribía al releer capítulos o al sincronizar lecturas al día
-- siguiente. La racha, en cambio, sí registró cada día en su momento: una
-- racha de N días terminando en last_active_date significa N días
-- consecutivos contados por bump_streak con lectura real (salvo los puentes
-- de gracia). Este backfill marca ese rango como leído para que el calendario
-- vuelva a ser congruente con la racha que el usuario ve.
--
-- Límite conocido: solo se puede excluir el ÚLTIMO día puenteado con gracia
-- (grace_used_on); si una racha larga consumió gracia más de una vez, los
-- puentes anteriores no quedaron registrados y aparecerán como leídos. Es el
-- sesgo menor posible: unas pocas marcas de más frente a semanas de menos.
--
-- Idempotente: on conflict do nothing (la PK es user_id + day).

insert into public.reading_days (user_id, day)
select s.user_id, gs::date as day
from public.streaks s
cross join lateral generate_series(
  (s.last_active_date - (s.current_streak - 1))::timestamp,
  s.last_active_date::timestamp,
  interval '1 day'
) as gs
where s.current_streak > 0
  and s.last_active_date is not null
  and (s.grace_used_on is null or gs::date <> s.grace_used_on)
on conflict do nothing;

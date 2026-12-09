-- Aviso de racha en riesgo (nov. 2026): segundo aviso del día, por la tarde,
-- SOLO si la racha está en juego (no se ha leído hoy), en recuperación o la
-- está cubriendo la gracia. Lo envía el mismo /api/push/send horario.
--   streak_reminder_hour: hora local del aviso (null = apagado; 20 por defecto).
--   last_streak_notified_day: día local del último aviso de racha (uno al día).
-- Idempotente.

alter table public.push_subscriptions
  add column if not exists streak_reminder_hour integer default 20
    check (streak_reminder_hour is null or streak_reminder_hour between 0 and 23),
  add column if not exists last_streak_notified_day date;

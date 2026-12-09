-- Nov. 2026: el panel ya no pide categoría al programar el versículo del día
-- ni al escribir un devocional (eran pocas, se elegían deprisa y no se veían).
-- La columna se conserva por compatibilidad con un valor por defecto.
-- `theme_verses` deja de escribirse y de leerse («Temas» usa solo la lista
-- elegida a mano de la app); la tabla se conserva.
alter table public.scheduled_daily_verses
  alter column category set default 'general';

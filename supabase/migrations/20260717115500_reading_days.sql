-- reading_days: registro explícito de los días (calendario LOCAL del usuario)
-- en que completó al menos un capítulo.
--
-- Hasta ahora el calendario de lectura se derivaba de reading_progress.read_at,
-- y eso pierde días por dos vías:
--   1. markChapterRead hace upsert por (user, libro, capítulo) y SOBREESCRIBE
--      read_at: releer un capítulo borra la única evidencia del día en que se
--      leyó originalmente.
--   2. La cola local de finalizaciones pendientes (activityQueue) puede
--      registrar al día siguiente una lectura de ayer: bump_streak sí recibe
--      el día correcto (la racha continúa), pero read_at queda estampado con
--      el día del flush — el calendario muestra el hueco aunque la racha siga.
--
-- registerDailyActivity inserta aquí el mismo día local (validado) que le pasa
-- a bump_streak, así que racha y calendario comparten fuente de verdad. Los
-- días históricos anteriores a esta tabla se siguen derivando de read_at
-- (unión en get_reading_stats).

create table if not exists public.reading_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.reading_days enable row level security;

drop policy if exists "reading_days_select_own" on public.reading_days;
create policy "reading_days_select_own"
  on public.reading_days for select
  using (auth.uid() = user_id);

-- Mismo margen que bump_streak (±1 día del reloj del servidor): tolera husos
-- horarios y el flush de la cola al día siguiente, pero impide fabricar
-- historial arbitrario.
drop policy if exists "reading_days_insert_own" on public.reading_days;
create policy "reading_days_insert_own"
  on public.reading_days for insert
  with check (
    auth.uid() = user_id
    and day between current_date - 1 and current_date + 1
  );

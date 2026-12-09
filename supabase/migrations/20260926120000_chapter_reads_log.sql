-- chapter_reads: registro de CADA lectura completada (capítulo + día local), en
-- vez de solo la última.
--
-- reading_progress tiene una fila por (usuario, libro, capítulo) y
-- markChapterRead SOBREESCRIBÍA read_at al releer, así que todo lo que se
-- contaba con read_at perdía lecturas:
--   - Reto del mes ("Lee 45 capítulos este mes"): releer un capítulo no
--     sumaba, y un capítulo leído el día 3 y releído el 20 contaba solo una vez.
--   - "Doble jornada" (5 capítulos en un día), fin de semana, madrugador…
--     también se evaluaban sobre la última lectura de cada capítulo.
-- Además, la cola offline (activityQueue) sincroniza al día siguiente y
-- read_at quedaba con la hora del flush, no la de la lectura.
--
-- Ahora markChapterRead llama a record_chapter_read, que:
--   1. inserta en chapter_reads el día LOCAL real de la lectura (una fila por
--      capítulo y día: releer el mismo capítulo el mismo día no duplica);
--   2. actualiza reading_progress sin mover read_at hacia atrás (greatest), con
--      la hora real de la lectura en vez de la del flush.
-- get_engagement_stats pasa a contar sobre chapter_reads.
--
-- Idempotente: if not exists / create or replace / on conflict do nothing.

create table if not exists public.chapter_reads (
  user_id uuid not null references auth.users (id) on delete cascade,
  book text not null,
  chapter int not null,
  day date not null,
  read_at timestamptz not null default now(),
  primary key (user_id, book, chapter, day)
);

create index if not exists chapter_reads_user_day_idx on public.chapter_reads (user_id, day);

alter table public.chapter_reads enable row level security;

-- Solo lectura propia. La escritura va SIEMPRE por record_chapter_read
-- (security definer, valida el día), nunca con insert directo.
drop policy if exists "chapter_reads_select_own" on public.chapter_reads;
create policy "chapter_reads_select_own"
  on public.chapter_reads for select
  using (auth.uid() = user_id);

-- Backfill: el historial conocido es la última lectura de cada capítulo. El
-- día local se estima con el huso de su suscripción push; sin ella, UTC-5
-- (mismo criterio que 20260925120000).
insert into public.chapter_reads (user_id, book, chapter, day, read_at)
select rp.user_id, rp.book, rp.chapter,
       ((rp.read_at at time zone 'UTC') + make_interval(mins => coalesce(
         (select ps.tz_offset_min from public.push_subscriptions ps
           where ps.user_id = rp.user_id limit 1), -300)))::date,
       rp.read_at
from public.reading_progress rp
on conflict do nothing;

create or replace function public.record_chapter_read(
  p_book text,
  p_chapter integer,
  p_day date default null,
  p_read_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  d date;
  at_ timestamptz;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_book is null or length(p_book) = 0 or length(p_book) > 64
     or p_chapter is null or p_chapter < 1 or p_chapter > 200 then
    raise exception 'invalid chapter';
  end if;

  -- Día local del cliente: se acepta hasta 7 días atrás (lecturas offline que
  -- se sincronizan tarde) y +1 por husos adelantados. Esto NO toca la racha
  -- (bump_streak mantiene su margen de ±1): solo el registro de lecturas.
  if p_day is not null and p_day between current_date - 7 and current_date + 1 then
    d := p_day;
  else
    d := current_date;
  end if;

  -- Hora real de la lectura (cola offline); nunca futura ni más vieja que el
  -- margen anterior.
  if p_read_at is not null and p_read_at <= now() and p_read_at >= now() - interval '8 days' then
    at_ := p_read_at;
  else
    at_ := now();
  end if;

  insert into public.chapter_reads (user_id, book, chapter, day, read_at)
  values (uid, p_book, p_chapter, d, at_)
  on conflict do nothing;

  -- Última lectura por capítulo (cuadrícula del libro, "continuar leyendo"):
  -- un flush tardío de una lectura vieja no debe retroceder read_at.
  insert into public.reading_progress as t (user_id, book, chapter, read_at)
  values (uid, p_book, p_chapter, at_)
  on conflict (user_id, book, chapter)
  do update set read_at = greatest(t.read_at, excluded.read_at);
end;
$$;

revoke all on function public.record_chapter_read(text, integer, date, timestamptz) from public, anon;
grant execute on function public.record_chapter_read(text, integer, date, timestamptz) to authenticated;

-- get_engagement_stats sobre chapter_reads (misma forma de salida). Sigue
-- filtrando SIEMPRE por auth.uid() (ver 20260925120000).
create or replace function public.get_engagement_stats(p_tz_offset_min integer default 0)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with offs as (
    select make_interval(mins => greatest(-840, least(840, p_tz_offset_min))) as tz
  ),
  now_local as (
    select ((now() at time zone 'UTC') + (select tz from offs))::date as d
  ),
  reads as (
    select cr.day, (cr.read_at at time zone 'UTC') + o.tz as ts
    from chapter_reads cr, offs o
    where cr.user_id = auth.uid()
  ),
  per_day as (
    select day, count(*)::int as n
    from reads
    group by day
  )
  select jsonb_build_object(
    'highlights',       (select count(*)::int from highlights where user_id = auth.uid()),
    'notes',            (select count(*)::int from notes where user_id = auth.uid()),
    'favorites',        (select count(*)::int from favorites where user_id = auth.uid()),
    'favoriteBooks',    (select count(distinct book)::int from favorites where user_id = auth.uid()),
    'maxChaptersInDay', coalesce((select max(n) from per_day), 0),
    'readWeekend',      coalesce((select bool_or(extract(dow from day) in (0, 6)) from reads), false),
    'earlyBird',        coalesce((select bool_or(extract(hour from ts) < 7) from reads), false),
    'nightOwl',         coalesce((select bool_or(extract(hour from ts) >= 22) from reads), false),
    'chaptersThisMonth', coalesce((
      select count(*)::int
      from reads
      where date_trunc('month', day) = date_trunc('month', (select d from now_local))
    ), 0)
  );
$$;

revoke execute on function public.get_engagement_stats(integer) from public, anon;
grant execute on function public.get_engagement_stats(integer) to authenticated;


-- PROFILES
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  theme_preference text not null default 'system' check (theme_preference in ('system','light','dark')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "profiles_select_own" on public.profiles for select using (auth.uid() = id);
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id);
create policy "profiles_insert_own" on public.profiles for insert with check (auth.uid() = id);

-- STREAKS
create table public.streaks (
  user_id uuid primary key references auth.users(id) on delete cascade,
  current_streak int not null default 0,
  longest_streak int not null default 0,
  last_active_date date,
  updated_at timestamptz not null default now()
);
alter table public.streaks enable row level security;
create policy "streaks_select_own" on public.streaks for select using (auth.uid() = user_id);
create policy "streaks_upsert_own" on public.streaks for insert with check (auth.uid() = user_id);
create policy "streaks_update_own" on public.streaks for update using (auth.uid() = user_id);

-- READING PROGRESS
create table public.reading_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book text not null,
  chapter int not null,
  read_at timestamptz not null default now(),
  unique (user_id, book, chapter)
);
alter table public.reading_progress enable row level security;
create policy "rp_select_own" on public.reading_progress for select using (auth.uid() = user_id);
create policy "rp_insert_own" on public.reading_progress for insert with check (auth.uid() = user_id);
create policy "rp_update_own" on public.reading_progress for update using (auth.uid() = user_id);
create policy "rp_delete_own" on public.reading_progress for delete using (auth.uid() = user_id);
create index reading_progress_user_read_at_idx on public.reading_progress(user_id, read_at desc);

-- FAVORITES
create table public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book text not null,
  chapter int not null,
  verse int not null,
  reference text not null,
  text_snapshot text not null,
  created_at timestamptz not null default now(),
  unique (user_id, book, chapter, verse)
);
alter table public.favorites enable row level security;
create policy "fav_select_own" on public.favorites for select using (auth.uid() = user_id);
create policy "fav_insert_own" on public.favorites for insert with check (auth.uid() = user_id);
create policy "fav_delete_own" on public.favorites for delete using (auth.uid() = user_id);

-- HIGHLIGHTS
create table public.highlights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book text not null,
  chapter int not null,
  verse int not null,
  color text not null check (color in ('aqua','sage','lavender','pink','vanilla','peach')),
  created_at timestamptz not null default now(),
  unique (user_id, book, chapter, verse)
);
alter table public.highlights enable row level security;
create policy "hl_select_own" on public.highlights for select using (auth.uid() = user_id);
create policy "hl_insert_own" on public.highlights for insert with check (auth.uid() = user_id);
create policy "hl_update_own" on public.highlights for update using (auth.uid() = user_id);
create policy "hl_delete_own" on public.highlights for delete using (auth.uid() = user_id);

-- NOTES
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book text not null,
  chapter int not null,
  verse int,
  reference text not null,
  excerpt text,
  note text not null,
  color text not null default 'aqua' check (color in ('aqua','sage','lavender','pink','vanilla','peach')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.notes enable row level security;
create policy "notes_select_own" on public.notes for select using (auth.uid() = user_id);
create policy "notes_insert_own" on public.notes for insert with check (auth.uid() = user_id);
create policy "notes_update_own" on public.notes for update using (auth.uid() = user_id);
create policy "notes_delete_own" on public.notes for delete using (auth.uid() = user_id);
create index notes_user_created_idx on public.notes(user_id, created_at desc);

-- Trigger: create profile + streak row on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)));
  insert into public.streaks (user_id) values (new.id);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Function: bump streak (called from server fn after marking a chapter as read)
create or replace function public.bump_streak(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.streaks%rowtype;
  today date := current_date;
begin
  select * into s from public.streaks where user_id = p_user;
  if not found then
    insert into public.streaks (user_id, current_streak, longest_streak, last_active_date)
    values (p_user, 1, 1, today);
    return;
  end if;

  if s.last_active_date = today then
    return;
  elsif s.last_active_date = today - 1 then
    update public.streaks
      set current_streak = s.current_streak + 1,
          longest_streak = greatest(s.longest_streak, s.current_streak + 1),
          last_active_date = today,
          updated_at = now()
      where user_id = p_user;
  else
    update public.streaks
      set current_streak = 1,
          longest_streak = greatest(s.longest_streak, 1),
          last_active_date = today,
          updated_at = now()
      where user_id = p_user;
  end if;
end;
$$;

-- Updated_at trigger for profiles + notes
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger notes_set_updated_at before update on public.notes
  for each row execute function public.set_updated_at();

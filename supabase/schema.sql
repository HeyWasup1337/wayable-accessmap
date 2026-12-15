-- Wayable: схема базы для Supabase (бесплатный тариф).
-- Откройте Supabase → SQL Editor → New query, вставьте весь файл и нажмите Run.
-- Скрипт можно запускать повторно: он ничего не сломает.

create extension if not exists pgcrypto;

create table if not exists public.places (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (char_length(name) between 1 and 80),
  type              text not null check (type in ('ramp', 'elevator', 'toilet', 'parking', 'problem')),
  description       text check (description is null or char_length(description) <= 500),
  rating            int  not null check (rating between 1 and 5),
  lat               double precision not null check (lat between -90 and 90),
  lng               double precision not null check (lng between -180 and 180),
  -- фото хранится как сжатая картинка data:image/jpeg (приложение уменьшает его до ~100–200 КБ)
  photo             text check (photo is null or (photo like 'data:image/%' and char_length(photo) < 600000)),
  confirms          int  not null default 0,
  outdated          int  not null default 0,
  last_confirmed_at timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists places_created_idx on public.places (created_at desc);

-- Автоматически обновлять updated_at
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists places_touch on public.places;
create trigger places_touch before update on public.places
for each row execute function public.touch_updated_at();

-- Голос «всё ещё так» / «уже не так»: атомарно увеличивает счётчик
create or replace function public.vote_place(p_id uuid, p_kind text)
returns setof public.places
language sql security definer set search_path = public as $$
  update public.places
     set confirms          = confirms + case when p_kind = 'confirm'  then 1 else 0 end,
         outdated          = outdated + case when p_kind = 'outdated' then 1 else 0 end,
         last_confirmed_at = case when p_kind = 'confirm' then now() else last_confirmed_at end
   where id = p_id and p_kind in ('confirm', 'outdated')
  returning *;
$$;
grant execute on function public.vote_place(uuid, text) to anon, authenticated;

-- Доступ: для хакатона читать, добавлять, менять и удалять может любой.
-- Для реального запуска добавьте вход (Supabase Auth) и ограничьте update/delete автором.
alter table public.places enable row level security;

drop policy if exists "places read"   on public.places;
drop policy if exists "places insert" on public.places;
drop policy if exists "places update" on public.places;
drop policy if exists "places delete" on public.places;

create policy "places read"   on public.places for select using (true);
create policy "places insert" on public.places for insert with check (true);
create policy "places update" on public.places for update using (true) with check (true);
create policy "places delete" on public.places for delete using (true);

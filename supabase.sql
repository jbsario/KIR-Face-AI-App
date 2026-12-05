-- KIR Face AI: Supabase setup (optional cloud sync)
-- Supabase dashboard → SQL Editor → New query → paste all → Run

create table if not exists public.people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  role text default '',
  active boolean default true,
  created_at bigint default (extract(epoch from now()) * 1000)::bigint
);

create table if not exists public.samples (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  descriptor real[] not null,          -- 128-number face signature
  image text,                          -- small JPEG face photo (data URL)
  source text,                         -- capture | upload | scan | review | correction | auto
  quality real default 0,
  created_at bigint default (extract(epoch from now()) * 1000)::bigint
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ts bigint not null,
  last_ts bigint,
  camera text,
  person_id uuid references public.people(id) on delete set null,
  name text,
  score real default 0,
  status text,                         -- known | unknown | labeled | ignored
  image text,
  quality real default 0,
  descriptor real[],
  seen int default 1
);

-- Pay rate for the weekly time sheet (safe to run again on an existing database)
alter table public.people add column if not exists rate real default 0;
alter table public.people add column if not exists rate_type text default 'day';  -- day | hour

create index if not exists events_user_ts on public.events (user_id, ts desc);
create index if not exists events_status on public.events (user_id, status);
create index if not exists samples_person on public.samples (person_id);

-- Each login only sees its own data (also makes it ready for multiple clients)
alter table public.people  enable row level security;
alter table public.samples enable row level security;
alter table public.events  enable row level security;

drop policy if exists own_people on public.people;
drop policy if exists own_samples on public.samples;
drop policy if exists own_events on public.events;
create policy own_people  on public.people  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_samples on public.samples for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_events  on public.events  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

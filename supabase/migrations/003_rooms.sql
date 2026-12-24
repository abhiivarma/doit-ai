-- DOIT AI Private Study Rooms (Section 06 & 07)
-- Strict privacy: no webcam, no voice audio, no private documents or raw answers.

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  invite_digest text not null unique,
  expires_at timestamptz not null,
  start_at timestamptz,
  duration_minutes integer not null default 25 check (duration_minutes > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.room_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  alias text not null,
  ready boolean not null default false,
  verified_xp integer not null default 0 check (verified_xp >= 0),
  joined_at timestamptz not null default now(),
  unique (room_id, user_id)
);

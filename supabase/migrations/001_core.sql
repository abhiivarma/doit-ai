-- DOIT AI Core Schema (Section 07 of DOIT_AI_BUILD.md)
-- Privacy-first: No face templates, no gaze traces, no webcam frames stored.

create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Learner',
  language text not null default 'en-IN',
  timezone text not null default 'Asia/Kolkata',
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  goal text not null,
  deadline timestamptz,
  availability jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  filename text not null,
  mime_type text not null,
  extraction_state text not null default 'pending',
  page_count integer not null default 1 check (page_count >= 1),
  created_at timestamptz not null default now()
);

create table if not exists public.chunks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  material_id uuid not null references public.materials(id) on delete cascade,
  page integer not null default 1 check (page >= 1),
  excerpt text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.topics (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  parent_id uuid references public.topics(id) on delete cascade,
  title text not null,
  order_index integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete cascade,
  objective text not null,
  marks integer check (marks is null or marks > 0),
  minutes integer not null check (minutes > 0),
  due_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed', 'skipped')),
  source_refs jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  mode text not null default 'planned' check (mode in ('planned', 'pomodoro', 'countdown', 'stopwatch')),
  planned_seconds integer not null check (planned_seconds >= 0),
  active_seconds integer not null default 0 check (active_seconds >= 0),
  state text not null default 'ready',
  revision integer not null default 1,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Only one active session per learner at a time
create unique index if not exists idx_one_active_session_per_owner
  on public.sessions(owner_id)
  where state in ('ready', 'focusing', 'checking', 'paused', 'break', 'recall');

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null references public.sessions(id) on delete cascade,
  event_type text not null,
  event_time timestamptz not null default now(),
  event_key text not null,
  unique (owner_id, event_key)
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  prompt text not null,
  rubric jsonb not null,
  source_references jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.attempts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null references public.sessions(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  points numeric not null check (points >= 0),
  max_points numeric not null check (max_points > 0 and points <= max_points),
  feedback jsonb not null default '{}'::jsonb,
  verification text not null default 'practice_demo' check (verification in ('live_sarvam', 'practice_demo', 'assisted', 'self_reported')),
  transcript text,
  created_at timestamptz not null default now()
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete cascade,
  due_at timestamptz not null,
  interval_step integer not null default 1 check (interval_step in (1, 3, 7)),
  status text not null default 'open' check (status in ('open', 'completed')),
  created_at timestamptz not null default now()
);

create unique index if not exists idx_one_open_review_per_topic
  on public.reviews(owner_id, topic_id)
  where status = 'open';

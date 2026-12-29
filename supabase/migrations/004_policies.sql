-- DOIT AI Row-Level Security Policies (Section 07)
-- Denies anonymous cross-account reads and enforces strict owner isolation.
-- Idempotent: safe to re-run without 42710 duplicate-policy errors.

alter table public.profiles enable row level security;
alter table public.courses enable row level security;
alter table public.materials enable row level security;
alter table public.chunks enable row level security;
alter table public.topics enable row level security;
alter table public.tasks enable row level security;
alter table public.sessions enable row level security;
alter table public.events enable row level security;
alter table public.questions enable row level security;
alter table public.attempts enable row level security;
alter table public.reviews enable row level security;
alter table public.reward_ledger enable row level security;
alter table public.inventory enable row level security;
alter table public.usage enable row level security;
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;

drop policy if exists "profiles_owner_all" on public.profiles;
create policy "profiles_owner_all" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "courses_owner_all" on public.courses;
create policy "courses_owner_all" on public.courses
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "materials_owner_all" on public.materials;
create policy "materials_owner_all" on public.materials
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "chunks_owner_all" on public.chunks;
create policy "chunks_owner_all" on public.chunks
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "topics_owner_all" on public.topics;
create policy "topics_owner_all" on public.topics
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "tasks_owner_all" on public.tasks;
create policy "tasks_owner_all" on public.tasks
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "sessions_owner_all" on public.sessions;
create policy "sessions_owner_all" on public.sessions
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "events_owner_all" on public.events;
create policy "events_owner_all" on public.events
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- Live answer keys & rubrics remain server-only; owners can delete their question rows
drop policy if exists "questions_owner_insert_delete" on public.questions;
create policy "questions_owner_insert_delete" on public.questions
  for delete using (auth.uid() = owner_id);

drop policy if exists "attempts_owner_all" on public.attempts;
create policy "attempts_owner_all" on public.attempts
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "reviews_owner_all" on public.reviews;
create policy "reviews_owner_all" on public.reviews
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "reward_ledger_owner_select" on public.reward_ledger;
create policy "reward_ledger_owner_select" on public.reward_ledger
  for select using (auth.uid() = owner_id);

drop policy if exists "inventory_owner_all" on public.inventory;
create policy "inventory_owner_all" on public.inventory
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- Usage table has no client policy (service role only)

-- Rooms: visible only to host or confirmed members (no public directory)
-- Non-recursive SECURITY DEFINER helpers prevent Postgres 42P17 RLS recursion between rooms & room_members
-- Restrict caller probing: authenticated callers can only check their own auth.uid() membership
create or replace function public.is_room_member(p_room_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select (auth.uid() is null or p_user_id = auth.uid()) and exists (
    select 1 from public.room_members
    where room_id = p_room_id and user_id = p_user_id
  );
$$;

create or replace function public.is_room_host(p_room_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select (auth.uid() is null or p_user_id = auth.uid()) and exists (
    select 1 from public.rooms
    where id = p_room_id and host_id = p_user_id
  );
$$;

drop policy if exists "rooms_member_select" on public.rooms;
create policy "rooms_member_select" on public.rooms
  for select using (
    auth.uid() = host_id
    or public.is_room_member(id, auth.uid())
  );

drop policy if exists "rooms_host_modify" on public.rooms;
create policy "rooms_host_modify" on public.rooms
  for all using (auth.uid() = host_id) with check (auth.uid() = host_id);

drop policy if exists "room_members_member_select" on public.room_members;
create policy "room_members_member_select" on public.room_members
  for select using (
    auth.uid() = user_id
    or public.is_room_host(room_id, auth.uid())
    or public.is_room_member(room_id, auth.uid())
  );

drop policy if exists "room_members_self_insert" on public.room_members;
create policy "room_members_self_insert" on public.room_members
  for insert with check (auth.uid() = user_id);

drop policy if exists "room_members_self_update" on public.room_members;
create policy "room_members_self_update" on public.room_members
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "room_members_host_remove" on public.room_members;
create policy "room_members_host_remove" on public.room_members
  for delete using (
    auth.uid() = user_id
    or public.is_room_host(room_id, auth.uid())
  );

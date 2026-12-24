-- DOIT AI Row-Level Security Policies (Section 07)
-- Denies anonymous cross-account reads and enforces strict owner isolation.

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

create policy "profiles_owner_all" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

create policy "courses_owner_all" on public.courses
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "materials_owner_all" on public.materials
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "chunks_owner_all" on public.chunks
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "topics_owner_all" on public.topics
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "tasks_owner_all" on public.tasks
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "sessions_owner_all" on public.sessions
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "events_owner_all" on public.events
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- Live answer keys & rubrics remain server-only; learners only read prompts if needed via API
create policy "questions_owner_insert_delete" on public.questions
  for delete using (auth.uid() = owner_id);

create policy "attempts_owner_all" on public.attempts
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "reviews_owner_all" on public.reviews
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "reward_ledger_owner_select" on public.reward_ledger
  for select using (auth.uid() = owner_id);

create policy "inventory_owner_all" on public.inventory
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- Usage table has no client policy (service role only)

-- Rooms: visible only to host or confirmed members (no public directory)
create policy "rooms_member_select" on public.rooms
  for select using (
    auth.uid() = host_id
    or exists (
      select 1 from public.room_members rm
      where rm.room_id = rooms.id and rm.user_id = auth.uid()
    )
  );

create policy "rooms_host_modify" on public.rooms
  for all using (auth.uid() = host_id) with check (auth.uid() = host_id);

create policy "room_members_member_select" on public.room_members
  for select using (
    exists (
      select 1 from public.room_members rm2
      where rm2.room_id = room_members.room_id and rm2.user_id = auth.uid()
    )
  );

create policy "room_members_self_update" on public.room_members
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "room_members_host_remove" on public.room_members
  for delete using (
    auth.uid() = user_id
    or exists (
      select 1 from public.rooms r where r.id = room_members.room_id and r.host_id = auth.uid()
    )
  );

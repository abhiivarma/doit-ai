-- Idempotent fix for Postgres 42P17 (infinite recursion in room_members RLS)
-- and Postgres 42501 (permission denied on public schema/tables/RPC for authenticated users),
-- plus RPC hardening and invite-digest room join helper.
-- Run once in Supabase SQL Editor on live projects created from migrations 001-005.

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

create or replace function public.complete_study_session(
  p_owner_id uuid,
  p_session_id uuid,
  p_reward_key text,
  p_xp integer,
  p_coins integer,
  p_reason text
) returns table (awarded boolean, total_xp integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session_owner uuid;
  v_inserted integer;
  v_total integer;
  v_safe_xp integer := least(greatest(coalesce(p_xp, 0), 0), 35);
  v_safe_coins integer := least(greatest(coalesce(p_coins, 0), 0), 20);
begin
  if auth.uid() is not null and auth.uid() <> p_owner_id then
    raise exception 'Unauthorized session completion';
  end if;

  select owner_id into v_session_owner from public.sessions where id = p_session_id;
  if v_session_owner is null or v_session_owner <> p_owner_id then
    raise exception 'Unauthorized session completion';
  end if;

  update public.sessions
    set state = 'ended', ended_at = now(), updated_at = now()
    where id = p_session_id and owner_id = p_owner_id;

  insert into public.reward_ledger (owner_id, reward_key, delta_xp, delta_coins, reason)
    values (p_owner_id, p_reward_key, v_safe_xp, v_safe_coins, p_reason)
    on conflict (owner_id, reward_key) do nothing;

  get diagnostics v_inserted = row_count;
  select coalesce(sum(delta_xp), 0) into v_total from public.reward_ledger where owner_id = p_owner_id;

  return query select (v_inserted > 0), v_total;
end;
$$;

create or replace function public.join_room_by_digest(
  p_invite_digest text,
  p_alias text
) returns table (
  id uuid,
  host_id uuid,
  title text,
  expires_at timestamptz,
  start_at timestamptz,
  duration_minutes integer,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_clean_alias text := coalesce(nullif(trim(p_alias), ''), 'Scholar');
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_room
  from public.rooms r
  where r.invite_digest = p_invite_digest
    and r.expires_at > now()
  limit 1;

  if not found then
    return;
  end if;

  insert into public.room_members (room_id, user_id, alias, ready)
  values (v_room.id, v_uid, left(v_clean_alias, 40), true)
  on conflict (room_id, user_id) do update
    set alias = excluded.alias,
        ready = true;

  return query select v_room.id, v_room.host_id, v_room.title, v_room.expires_at, v_room.start_at, v_room.duration_minutes, v_room.created_at;
end;
$$;

drop policy if exists "rooms_member_select" on public.rooms;
create policy "rooms_member_select" on public.rooms
  for select using (
    auth.uid() = host_id
    or public.is_room_member(id, auth.uid())
  );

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

drop policy if exists "room_members_host_remove" on public.room_members;
create policy "room_members_host_remove" on public.room_members
  for delete using (
    auth.uid() = user_id
    or public.is_room_host(room_id, auth.uid())
  );

grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant select, insert, update, delete on
  public.profiles, public.courses, public.materials, public.chunks,
  public.topics, public.tasks, public.sessions, public.events,
  public.questions, public.attempts, public.reviews, public.inventory,
  public.rooms, public.room_members
  to authenticated;
grant select on public.reward_ledger to authenticated;
revoke all on public.usage from anon, authenticated;
grant all on all sequences in schema public to authenticated, service_role;
grant execute on function public.is_room_member(uuid, uuid) to authenticated, service_role;
grant execute on function public.is_room_host(uuid, uuid) to authenticated, service_role;
grant execute on function public.complete_study_session(uuid, uuid, text, integer, integer, text)
  to authenticated, service_role;
grant execute on function public.join_room_by_digest(text, text) to authenticated, service_role;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(split_part(new.email, '@', 1), ''), 'Learner')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

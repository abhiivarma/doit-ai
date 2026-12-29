-- DOIT AI Rewards, Inventory & Atomic Usage Metering (Section 07 & 09)

create table if not exists public.reward_ledger (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  reward_key text not null,
  delta_xp integer not null default 0 check (delta_xp >= 0),
  delta_coins integer not null default 0 check (delta_coins >= 0),
  reason text not null,
  created_at timestamptz not null default now(),
  unique (owner_id, reward_key)
);

create table if not exists public.inventory (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  item_key text not null,
  unlocked_at timestamptz not null default now(),
  unique (owner_id, item_key)
);

-- Server-only atomic budget tracking (no raw user content logged)
create table if not exists public.usage (
  id uuid primary key default gen_random_uuid(),
  actor_key text not null,
  operation text not null,
  units integer not null default 0 check (units >= 0),
  reservation_inr numeric(10,4) not null default 0,
  actual_inr numeric(10,4) not null default 0,
  created_at timestamptz not null default now()
);

-- Atomic cloud XP completion RPC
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

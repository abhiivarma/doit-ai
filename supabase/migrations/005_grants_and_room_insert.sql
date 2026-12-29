-- Grants, auto-profile trigger, and room member insert policy for live Supabase project.
-- Run once in the Supabase SQL Editor if REST API returns 42501 permission denied.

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
grant execute on function public.complete_study_session(uuid, uuid, text, integer, integer, text)
  to authenticated, service_role;

drop policy if exists "room_members_self_insert" on public.room_members;
create policy "room_members_self_insert" on public.room_members
  for insert with check (auth.uid() = user_id);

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

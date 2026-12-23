-- WallyPad shared rooms. Run once in the Supabase SQL editor of a new project.
-- Safe to run again: it keeps existing rooms.

create table if not exists public.wallypad_rooms (
  room_code text primary key check (char_length(room_code) between 4 and 20),
  pin_hash text not null,
  household jsonb not null,
  updated_at timestamptz not null default now()
);

-- Direct access only reveals that a room changed. The household and the PIN
-- hash can only be reached through the functions below, which check the PIN.
alter table public.wallypad_rooms enable row level security;
revoke all on public.wallypad_rooms from anon, authenticated;
grant select (room_code, updated_at) on public.wallypad_rooms to anon, authenticated;

drop policy if exists "Room changes are visible" on public.wallypad_rooms;
create policy "Room changes are visible"
  on public.wallypad_rooms for select to anon, authenticated using (true);

create or replace function public.fetch_room_with_pin(p_room_code text, p_pin_hash text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  result jsonb;
begin
  select r.household into result
  from public.wallypad_rooms r
  where r.room_code = p_room_code and r.pin_hash = p_pin_hash;
  if result is null then
    raise exception 'Wrong room code or PIN.';
  end if;
  return result;
end;
$$;

create or replace function public.upsert_room_with_pin(
  p_room_code text, p_pin_hash text, p_household jsonb, p_deleted_ids text[]
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.wallypad_rooms as r (room_code, pin_hash, household)
  values (
    p_room_code, p_pin_hash,
    p_household || jsonb_build_object('deletedIds', to_jsonb(coalesce(p_deleted_ids, '{}')))
  )
  on conflict (room_code) do update
    set household = excluded.household, updated_at = now()
    where r.pin_hash = excluded.pin_hash;
  if not found then
    raise exception 'Wrong room code or PIN.';
  end if;
end;
$$;

revoke all on function public.fetch_room_with_pin(text, text) from public;
revoke all on function public.upsert_room_with_pin(text, text, jsonb, text[]) from public;
grant execute on function public.fetch_room_with_pin(text, text) to anon, authenticated;
grant execute on function public.upsert_room_with_pin(text, text, jsonb, text[]) to anon, authenticated;

-- Live updates.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'wallypad_rooms'
  ) then
    alter publication supabase_realtime add table public.wallypad_rooms;
  end if;
end;
$$;

notify pgrst, 'reload schema';

-- Let members stand up (seat_number null) and sit again without leaving the room.
alter table public.study_room_members
  alter column seat_number drop not null;

alter table public.study_room_members
  drop constraint if exists study_room_members_seat_number_check;

alter table public.study_room_members
  add constraint study_room_members_seat_number_check
  check (seat_number is null or seat_number between 1 and 3);

alter table public.study_room_members
  drop constraint if exists study_room_members_room_id_seat_number_key;

create unique index if not exists study_room_members_room_seat_unique
  on public.study_room_members (room_id, seat_number)
  where seat_number is not null;

create or replace function public.stand_from_study_seat()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  update public.study_room_members
  set seat_number = null,
      status = 'idle',
      last_seen_at = now()
  where user_id = auth.uid();
end;
$$;

revoke all on function public.stand_from_study_seat() from public;
grant execute on function public.stand_from_study_seat() to authenticated;

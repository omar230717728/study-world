create or replace function public.take_study_room_seat(p_room_id bigint, p_seat_number integer)
returns table(room_id bigint, seat_number integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_is_private boolean;
  v_ended timestamptz;
  v_member boolean;
begin
  if v_user_id is null then
    raise exception 'Sign in to take a seat.' using errcode = '42501';
  end if;
  if p_seat_number is null or p_seat_number < 1 or p_seat_number > 3 then
    raise exception 'Choose a desk between 1 and 3.';
  end if;

  select r.is_private, r.ended_at into v_is_private, v_ended
  from public.study_rooms r
  where r.id = p_room_id;
  if not found then
    raise exception 'This study room was not found.';
  end if;
  if v_ended is not null then
    raise exception 'This study room has ended.';
  end if;

  v_member := exists (
    select 1 from public.study_room_members m
    where m.room_id = p_room_id and m.user_id = v_user_id
  );

  if not v_member then
    if v_is_private then
      raise exception 'Join this private room from its invitation first.';
    end if;
    if exists (
      select 1 from public.study_room_members m
      where m.room_id = p_room_id and m.seat_number = p_seat_number
    ) then
      raise exception 'That desk is already taken.';
    end if;
    insert into public.study_room_members(room_id, user_id, seat_number, status)
    values (p_room_id, v_user_id, p_seat_number, 'idle');
  else
    if exists (
      select 1 from public.study_room_members m
      where m.room_id = p_room_id
        and m.seat_number = p_seat_number
        and m.user_id <> v_user_id
    ) then
      raise exception 'That desk is already taken.';
    end if;
    update public.study_room_members
    set seat_number = p_seat_number,
        status = 'idle',
        last_seen_at = now()
    where room_id = p_room_id and user_id = v_user_id;
  end if;

  room_id := p_room_id;
  seat_number := p_seat_number;
  return next;
end;
$$;

revoke all on function public.take_study_room_seat(bigint, integer) from public;
grant execute on function public.take_study_room_seat(bigint, integer) to authenticated;

-- Study Together: return seat mates with nicknames/avatars.
-- Direct profiles SELECT is blocked by "own profile only" RLS, so desks
-- stayed empty for other people. Mirror get_project_room_members.

create or replace function public.get_study_room_members(p_room_id bigint)
returns table (
  user_id uuid,
  room_id bigint,
  seat_number integer,
  status text,
  nickname text,
  avatar_id integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    m.user_id,
    m.room_id,
    m.seat_number,
    m.status,
    p.nickname,
    p.avatar_id
  from public.study_room_members m
  join public.profiles p on p.id = m.user_id
  where m.room_id = p_room_id
    and public.is_study_room_member(p_room_id)
  order by m.seat_number nulls last, m.joined_at;
$$;

revoke all on function public.get_study_room_members(bigint) from public;
grant execute on function public.get_study_room_members(bigint) to authenticated;

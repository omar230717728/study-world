-- Durable seats so every classmate sees who sits where (presence alone was unreliable).
alter table public.study_space_members
  add column if not exists seat_number integer;

alter table public.study_space_members
  drop constraint if exists study_space_members_seat_number_check;

alter table public.study_space_members
  add constraint study_space_members_seat_number_check
  check (seat_number is null or seat_number between 1 and 24);

create unique index if not exists study_space_members_space_seat_unique
  on public.study_space_members (space_id, seat_number)
  where seat_number is not null;

grant update (seat_number) on public.study_space_members to authenticated;

drop policy if exists "Members can update their own seat" on public.study_space_members;
create policy "Members can update their own seat"
  on public.study_space_members for update to authenticated
  using (user_id = (select auth.uid()) and public.is_study_space_member(space_id))
  with check (user_id = (select auth.uid()) and public.is_study_space_member(space_id));

create or replace function public.get_study_space_seats(p_space_id bigint)
returns table (
  user_id uuid,
  nickname text,
  avatar_id integer,
  seat_number integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    m.user_id,
    p.nickname,
    p.avatar_id,
    m.seat_number
  from public.study_space_members m
  join public.profiles p on p.id = m.user_id
  where m.space_id = p_space_id
    and public.is_study_space_member(p_space_id)
  order by m.seat_number nulls last, m.joined_at;
$$;

revoke all on function public.get_study_space_seats(bigint) from public;
grant execute on function public.get_study_space_seats(bigint) to authenticated;

create or replace function public.take_study_space_seat(p_space_id bigint, p_seat_number integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Sign in to take a desk.' using errcode = '42501';
  end if;
  if p_seat_number is null or p_seat_number < 1 or p_seat_number > 24 then
    raise exception 'Choose a valid desk.';
  end if;
  if not public.is_study_space_member(p_space_id) then
    raise exception 'Join this Class Room before taking a desk.' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.study_space_members m
    where m.space_id = p_space_id
      and m.seat_number = p_seat_number
      and m.user_id <> v_user_id
  ) then
    raise exception 'That desk is already taken.';
  end if;

  update public.study_space_members
  set seat_number = p_seat_number
  where space_id = p_space_id and user_id = v_user_id;

  return p_seat_number;
end;
$$;

create or replace function public.stand_from_study_space_seat(p_space_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  update public.study_space_members
  set seat_number = null
  where space_id = p_space_id and user_id = auth.uid();
end;
$$;

revoke all on function public.take_study_space_seat(bigint, integer) from public;
revoke all on function public.stand_from_study_space_seat(bigint) from public;
grant execute on function public.take_study_space_seat(bigint, integer) to authenticated;
grant execute on function public.stand_from_study_space_seat(bigint) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.study_space_members;
exception when duplicate_object then null;
end $$;

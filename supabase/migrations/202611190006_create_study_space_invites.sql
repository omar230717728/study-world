create table if not exists public.study_space_invites (
  id uuid primary key default gen_random_uuid(),
  space_id bigint not null references public.study_spaces(id) on delete cascade,
  invited_user_id uuid not null references auth.users(id) on delete cascade,
  invited_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  unique (space_id, invited_user_id)
);

create index if not exists study_space_invites_invited_user_idx
  on public.study_space_invites(invited_user_id, status);

alter table public.study_space_invites enable row level security;
grant select on public.study_space_invites to authenticated;

create policy "Room members and invite participants can view invitations"
  on public.study_space_invites for select to authenticated
  using (
    public.is_study_space_member(space_id)
    or invited_user_id = (select auth.uid())
    or invited_by = (select auth.uid())
  );

create or replace function public.create_study_space_invite(
  p_space_id bigint,
  p_invited_user_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  invite_id uuid;
  invite_status text;
  room_name text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to invite a classmate.' using errcode = '42501';
  end if;
  if p_invited_user_id is null or p_invited_user_id = auth.uid() then
    raise exception 'Choose a different classmate to invite.' using errcode = '22023';
  end if;
  if not public.is_study_space_member(p_space_id) then
    raise exception 'Only room members can invite classmates.' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.study_space_members as member
    where member.space_id = p_space_id and member.user_id = p_invited_user_id
  ) then
    raise exception 'This classmate is already in the room.' using errcode = '23505';
  end if;
  if not exists (
    select 1
    from public.get_my_friendships() as friendship
    where friendship.other_user_id = p_invited_user_id
      and friendship.status = 'accepted'
  ) then
    raise exception 'You can invite Study World friends only.' using errcode = '42501';
  end if;

  select room.name into room_name
  from public.study_spaces as room
  where room.id = p_space_id;
  if room_name is null then
    raise exception 'This room is no longer available.' using errcode = '22023';
  end if;

  select invite.id, invite.status into invite_id, invite_status
  from public.study_space_invites as invite
  where invite.space_id = p_space_id and invite.invited_user_id = p_invited_user_id
  for update;

  if invite_id is not null and invite_status = 'pending' then
    return invite_id;
  elsif invite_id is not null then
    update public.study_space_invites
    set status = 'pending', invited_by = auth.uid(), created_at = now()
    where id = invite_id;
  else
    insert into public.study_space_invites(space_id, invited_user_id, invited_by)
    values (p_space_id, p_invited_user_id, auth.uid())
    returning id into invite_id;
  end if;

  insert into public.student_notifications(user_id, type, message)
  values (
    p_invited_user_id,
    'study_invite',
    format('You were invited to join %s. [class-room-invite:%s]', room_name, invite_id)
  );
  return invite_id;
end;
$$;

revoke all on function public.create_study_space_invite(bigint, uuid) from public;
grant execute on function public.create_study_space_invite(bigint, uuid) to authenticated;

create or replace function public.accept_study_space_invite(p_invite_id uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  invite public.study_space_invites%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in to accept this room invitation.' using errcode = '42501';
  end if;

  select * into invite
  from public.study_space_invites
  where id = p_invite_id and invited_user_id = auth.uid()
  for update;

  if not found then
    raise exception 'This room invitation is unavailable.' using errcode = '42501';
  end if;
  if invite.status not in ('pending', 'accepted') then
    raise exception 'This room invitation is no longer active.' using errcode = '22023';
  end if;

  update public.study_space_invites
  set status = 'accepted'
  where id = p_invite_id and status = 'pending';

  insert into public.study_space_members(space_id, user_id)
  values (invite.space_id, auth.uid())
  on conflict (space_id, user_id) do nothing;

  return invite.space_id;
end;
$$;

revoke all on function public.accept_study_space_invite(uuid) from public;
grant execute on function public.accept_study_space_invite(uuid) to authenticated;

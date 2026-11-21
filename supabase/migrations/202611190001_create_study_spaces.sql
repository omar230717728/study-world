-- Persistent class rooms are separate from the existing live, three-seat rooms.
create table if not exists public.study_spaces (
  id bigint generated always as identity primary key,
  name text not null check (char_length(trim(name)) between 2 and 60),
  created_at timestamptz not null default now()
);

create table if not exists public.study_space_members (
  space_id bigint not null references public.study_spaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (space_id, user_id)
);

create index if not exists study_space_members_user_id_idx
  on public.study_space_members(user_id, space_id);

alter table public.study_spaces enable row level security;
alter table public.study_space_members enable row level security;
grant select on public.study_spaces, public.study_space_members to authenticated;

create or replace function public.is_study_space_member(p_space_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.study_space_members as member
    where member.space_id = p_space_id
      and member.user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_study_space_member(bigint) from public;
grant execute on function public.is_study_space_member(bigint) to authenticated;

create policy "Members can view their study spaces"
  on public.study_spaces for select to authenticated
  using (public.is_study_space_member(id));

create policy "Members can view room membership"
  on public.study_space_members for select to authenticated
  using (public.is_study_space_member(space_id));

create or replace function public.create_study_space(p_name text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_space_id bigint;
  clean_name text := trim(p_name);
begin
  if auth.uid() is null then
    raise exception 'Sign in is required to create a room.' using errcode = '42501';
  end if;

  if clean_name is null or char_length(clean_name) < 2 or char_length(clean_name) > 60 then
    raise exception 'Room name must be between 2 and 60 characters.' using errcode = '22023';
  end if;

  insert into public.study_spaces(name)
  values (clean_name)
  returning id into new_space_id;

  insert into public.study_space_members(space_id, user_id)
  values (new_space_id, auth.uid());

  return new_space_id;
end;
$$;

revoke all on function public.create_study_space(text) from public;
grant execute on function public.create_study_space(text) to authenticated;

-- Private Realtime presence is visible only to members of the room topic.
create policy "Study space members can read room presence"
  on realtime.messages for select to authenticated
  using (
    realtime.topic() ~ '^study-space:[0-9]+$'
    and public.is_study_space_member(split_part(realtime.topic(), ':', 2)::bigint)
  );

create policy "Study space members can publish room presence"
  on realtime.messages for insert to authenticated
  with check (
    realtime.topic() ~ '^study-space:[0-9]+$'
    and public.is_study_space_member(split_part(realtime.topic(), ':', 2)::bigint)
  );

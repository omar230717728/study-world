-- A class room keeps its creator as owner and stores only encrypted AI credentials.
alter table public.study_spaces
  add column if not exists owner_id uuid references auth.users(id) on delete set null;

-- Existing rooms did not record an owner. Use the first member who joined as the
-- best available owner for rooms that already exist.
update public.study_spaces as room
set owner_id = (
  select member.user_id
  from public.study_space_members as member
  where member.space_id = room.id
  order by member.joined_at asc, member.user_id asc
  limit 1
)
where room.owner_id is null;

create index if not exists study_spaces_owner_id_idx
  on public.study_spaces(owner_id);

create table if not exists public.study_space_ai_keys (
  space_id bigint primary key references public.study_spaces(id) on delete cascade,
  encrypted_key text not null,
  nonce text not null,
  auth_tag text not null,
  updated_by uuid not null references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now()
);

alter table public.study_space_ai_keys enable row level security;
revoke all on public.study_space_ai_keys from anon, authenticated;
grant select, insert, update, delete on public.study_space_ai_keys to service_role;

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

  insert into public.study_spaces(name, owner_id)
  values (clean_name, auth.uid())
  returning id into new_space_id;

  insert into public.study_space_members(space_id, user_id)
  values (new_space_id, auth.uid());

  return new_space_id;
end;
$$;

revoke all on function public.create_study_space(text) from public;
grant execute on function public.create_study_space(text) to authenticated;

notify pgrst, 'reload schema';

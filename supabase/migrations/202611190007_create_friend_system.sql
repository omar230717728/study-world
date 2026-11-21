-- Friend discovery and requests used by the existing Study World home UI.
-- The RPCs expose only profile fields needed for the friend list and search.

-- Notifications are required by the existing home bell and friend actions.
create table if not exists public.student_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists student_notifications_user_created_idx
  on public.student_notifications(user_id, created_at desc);

alter table public.student_notifications replica identity full;
alter table public.student_notifications enable row level security;
grant select on public.student_notifications to authenticated;
grant update (is_read) on public.student_notifications to authenticated;

drop policy if exists "Students can view their own notifications"
  on public.student_notifications;
create policy "Students can view their own notifications"
  on public.student_notifications for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Students can mark their own notifications read"
  on public.student_notifications;
create policy "Students can mark their own notifications read"
  on public.student_notifications for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

do $$
begin
  alter publication supabase_realtime add table public.student_notifications;
exception
  when duplicate_object then null;
end;
$$;

create table if not exists public.student_friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  addressee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (requester_id <> addressee_id)
);

create unique index if not exists student_friendships_pair_idx
  on public.student_friendships (
    least(requester_id, addressee_id),
    greatest(requester_id, addressee_id)
  );

create index if not exists student_friendships_requester_status_idx
  on public.student_friendships(requester_id, status, created_at desc);
create index if not exists student_friendships_addressee_status_idx
  on public.student_friendships(addressee_id, status, created_at desc);

alter table public.student_friendships enable row level security;
grant select on public.student_friendships to authenticated;

drop policy if exists "Students can view their own friendship requests"
  on public.student_friendships;

create policy "Students can view their own friendship requests"
  on public.student_friendships for select to authenticated
  using (
    requester_id = (select auth.uid())
    or addressee_id = (select auth.uid())
  );

create or replace function public.find_students_by_nickname(p_query text)
returns table(student_id uuid, nickname text, avatar_id integer)
language sql
stable
security definer
set search_path = ''
as $$
  select profile.id, profile.nickname, profile.avatar_id
  from public.profiles as profile
  where auth.uid() is not null
    and profile.id <> auth.uid()
    and char_length(trim(coalesce(p_query, ''))) >= 2
    and profile.nickname ilike ('%' || trim(p_query) || '%')
  order by
    (lower(profile.nickname) = lower(trim(p_query))) desc,
    profile.nickname
  limit 20;
$$;

revoke all on function public.find_students_by_nickname(text) from public;
grant execute on function public.find_students_by_nickname(text) to authenticated;

create or replace function public.get_my_friendships()
returns table(
  id uuid,
  other_user_id uuid,
  nickname text,
  avatar_id integer,
  requester_id uuid,
  addressee_id uuid,
  status text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    friendship.id,
    case
      when friendship.requester_id = auth.uid() then friendship.addressee_id
      else friendship.requester_id
    end as other_user_id,
    profile.nickname,
    profile.avatar_id,
    friendship.requester_id,
    friendship.addressee_id,
    friendship.status,
    friendship.created_at
  from public.student_friendships as friendship
  join public.profiles as profile
    on profile.id = case
      when friendship.requester_id = auth.uid() then friendship.addressee_id
      else friendship.requester_id
    end
  where auth.uid() is not null
    and auth.uid() in (friendship.requester_id, friendship.addressee_id)
  order by friendship.created_at desc;
$$;

revoke all on function public.get_my_friendships() from public;
grant execute on function public.get_my_friendships() to authenticated;

create or replace function public.send_friend_request(p_addressee_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_id uuid;
  existing public.student_friendships%rowtype;
  sender_nickname text;
begin
  if auth.uid() is null then
    raise exception 'Sign in before adding a friend.' using errcode = '42501';
  end if;
  if p_addressee_id is null or p_addressee_id = auth.uid() then
    raise exception 'Choose another student.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_addressee_id) then
    raise exception 'That student could not be found.' using errcode = '22023';
  end if;

  select * into existing
  from public.student_friendships as friendship
  where least(friendship.requester_id, friendship.addressee_id)
          = least(auth.uid(), p_addressee_id)
    and greatest(friendship.requester_id, friendship.addressee_id)
          = greatest(auth.uid(), p_addressee_id)
  for update;

  if found then
    if existing.status = 'accepted' then
      raise exception 'You are already friends.' using errcode = '23505';
    elsif existing.status = 'pending' then
      if existing.requester_id = auth.uid() then
        raise exception 'Your friend request is already waiting for a response.' using errcode = '23505';
      else
        raise exception 'This student already sent you a request. Open Friends → Requests to respond.' using errcode = '23505';
      end if;
    end if;

    update public.student_friendships
    set requester_id = auth.uid(),
        addressee_id = p_addressee_id,
        status = 'pending',
        created_at = now(),
        responded_at = null
    where id = existing.id
    returning id into request_id;
  else
    insert into public.student_friendships(requester_id, addressee_id)
    values (auth.uid(), p_addressee_id)
    returning id into request_id;
  end if;

  select nickname into sender_nickname
  from public.profiles where id = auth.uid();

  insert into public.student_notifications(user_id, type, message)
  values (
    p_addressee_id,
    'friend_request',
    format('%s sent you a friend request.', coalesce(sender_nickname, 'A student'))
  );
  return request_id;
end;
$$;

revoke all on function public.send_friend_request(uuid) from public;
grant execute on function public.send_friend_request(uuid) to authenticated;

create or replace function public.respond_to_friend_request(
  p_request_id uuid,
  p_accept boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_row public.student_friendships%rowtype;
  responder_nickname text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to respond to this request.' using errcode = '42501';
  end if;

  update public.student_friendships
  set status = case when p_accept then 'accepted' else 'rejected' end,
      responded_at = now()
  where id = p_request_id
    and addressee_id = auth.uid()
    and status = 'pending'
  returning * into request_row;

  if not found then
    raise exception 'This friend request is no longer available.' using errcode = '22023';
  end if;

  if p_accept then
    select nickname into responder_nickname
    from public.profiles where id = auth.uid();

    insert into public.student_notifications(user_id, type, message)
    values (
      request_row.requester_id,
      'friend_accepted',
      format('%s accepted your friend request.', coalesce(responder_nickname, 'A student'))
    );
  end if;
end;
$$;

revoke all on function public.respond_to_friend_request(uuid, boolean) from public;
grant execute on function public.respond_to_friend_request(uuid, boolean) to authenticated;

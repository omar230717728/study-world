-- Persistent chat history for shared class rooms.
-- Messages are retained when a member leaves; only deleting the room removes them.

create table if not exists public.study_space_messages (
  id bigint generated always as identity primary key,
  space_id bigint not null references public.study_spaces(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  sender_nickname text not null check (char_length(trim(sender_nickname)) between 2 and 20),
  message text not null check (char_length(trim(message)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists study_space_messages_history_idx
  on public.study_space_messages(space_id, created_at desc, id desc);

alter table public.study_space_messages replica identity full;
alter table public.study_space_messages enable row level security;
grant select on public.study_space_messages to authenticated;
grant insert (space_id, user_id, message) on public.study_space_messages to authenticated;

drop policy if exists "Room members can read shared room chat history"
  on public.study_space_messages;
create policy "Room members can read shared room chat history"
  on public.study_space_messages for select to authenticated
  using (public.is_study_space_member(space_id));

drop policy if exists "Room members can send shared room chat messages"
  on public.study_space_messages;
create policy "Room members can send shared room chat messages"
  on public.study_space_messages for insert to authenticated
  with check (
    public.is_study_space_member(space_id)
    and user_id = (select auth.uid())
  );

create or replace function public.set_study_space_message_sender()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select nickname into new.sender_nickname
  from public.profiles
  where id = auth.uid();

  if new.sender_nickname is null then
    raise exception 'Set up your Study World profile before chatting.' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.set_study_space_message_sender() from public;
drop trigger if exists set_study_space_message_sender_before_insert
  on public.study_space_messages;
create trigger set_study_space_message_sender_before_insert
  before insert on public.study_space_messages
  for each row execute function public.set_study_space_message_sender();

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'study_space_messages'
  ) then
    alter publication supabase_realtime add table public.study_space_messages;
  end if;
end;
$$;

drop policy if exists "Study space members can read shared room chat channel"
  on realtime.messages;
create policy "Study space members can read shared room chat channel"
  on realtime.messages for select to authenticated
  using (
    realtime.topic() ~ '^study-space-chat:[0-9]+$'
    and public.is_study_space_member(split_part(realtime.topic(), ':', 2)::bigint)
  );

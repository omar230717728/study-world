-- Friend challenges use a private source PDF and a separate, server-graded
-- exam flow. Correct answers and the challenger's encrypted Gemini key never
-- leave service-role access until the challenge has finished.

create table if not exists public.study_challenges (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  topic text not null check (char_length(trim(topic)) between 2 and 100),
  source_name text not null check (char_length(source_name) between 1 and 255),
  source_path text not null unique,
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard')),
  question_count integer not null check (question_count in (5, 10, 15)),
  duration_seconds integer not null check (duration_seconds in (300, 600, 900)),
  status text not null default 'draft'
    check (status in ('draft', 'inviting', 'preparing', 'active', 'tie_pending', 'preparing_tie', 'finished', 'cancelled', 'expired')),
  current_round integer not null default 1 check (current_round between 1 and 3),
  current_contestants uuid[] not null default '{}',
  invite_expires_at timestamptz,
  tie_vote_expires_at timestamptz,
  started_at timestamptz,
  deadline_at timestamptz,
  finished_at timestamptz,
  winner_id uuid references auth.users(id) on delete set null,
  source_deleted boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists study_challenges_created_by_idx
  on public.study_challenges(created_by, created_at desc);
create index if not exists study_challenges_status_idx
  on public.study_challenges(status, invite_expires_at, tie_vote_expires_at);

create table if not exists public.study_challenge_members (
  challenge_id uuid not null references public.study_challenges(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('host', 'invited', 'accepted', 'ready', 'playing', 'submitted', 'withdrawn', 'declined', 'forfeited')),
  invited_at timestamptz not null default now(),
  responded_at timestamptz,
  ready_at timestamptz,
  final_score integer,
  xp_awarded integer not null default 0 check (xp_awarded >= 0),
  primary key (challenge_id, user_id)
);
create index if not exists study_challenge_members_user_idx
  on public.study_challenge_members(user_id, invited_at desc);

create table if not exists public.study_challenge_questions (
  challenge_id uuid not null references public.study_challenges(id) on delete cascade,
  round_number integer not null check (round_number between 1 and 3),
  question_index integer not null check (question_index between 0 and 14),
  question text not null check (char_length(question) between 1 and 700),
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4),
  primary key (challenge_id, round_number, question_index)
);

create table if not exists public.study_challenge_answer_keys (
  challenge_id uuid not null references public.study_challenges(id) on delete cascade,
  round_number integer not null check (round_number between 1 and 3),
  question_index integer not null check (question_index between 0 and 14),
  correct_index integer not null check (correct_index between 0 and 3),
  explanation text not null check (char_length(explanation) between 1 and 1000),
  primary key (challenge_id, round_number, question_index),
  foreign key (challenge_id, round_number, question_index)
    references public.study_challenge_questions(challenge_id, round_number, question_index)
    on delete cascade
);

create table if not exists public.study_challenge_attempts (
  challenge_id uuid not null references public.study_challenges(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  round_number integer not null check (round_number between 1 and 3),
  answers jsonb not null default '[]'::jsonb check (jsonb_typeof(answers) = 'array'),
  score integer not null default 0 check (score between 0 and 15),
  submitted_at timestamptz,
  primary key (challenge_id, user_id, round_number),
  foreign key (challenge_id, user_id)
    references public.study_challenge_members(challenge_id, user_id)
    on delete cascade
);

create table if not exists public.study_challenge_tie_votes (
  challenge_id uuid not null references public.study_challenges(id) on delete cascade,
  round_number integer not null check (round_number between 1 and 2),
  user_id uuid not null references auth.users(id) on delete cascade,
  agrees boolean not null,
  voted_at timestamptz not null default now(),
  primary key (challenge_id, round_number, user_id),
  foreign key (challenge_id, user_id)
    references public.study_challenge_members(challenge_id, user_id)
    on delete cascade
);

create table if not exists public.study_challenge_ai_keys (
  challenge_id uuid primary key references public.study_challenges(id) on delete cascade,
  encrypted_key text not null,
  nonce text not null,
  auth_tag text not null,
  updated_by uuid not null references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now()
);

alter table public.study_challenges enable row level security;
alter table public.study_challenge_members enable row level security;
alter table public.study_challenge_questions enable row level security;
alter table public.study_challenge_answer_keys enable row level security;
alter table public.study_challenge_attempts enable row level security;
alter table public.study_challenge_tie_votes enable row level security;
alter table public.study_challenge_ai_keys enable row level security;

grant select on public.study_challenges, public.study_challenge_members,
  public.study_challenge_questions, public.study_challenge_attempts to authenticated;
grant select, insert, update, delete on public.study_challenges, public.study_challenge_members,
  public.study_challenge_questions, public.study_challenge_attempts to service_role;
grant select, insert, update, delete on public.study_challenge_answer_keys,
  public.study_challenge_ai_keys to service_role;
grant select, insert, update, delete on public.study_challenge_tie_votes to service_role;

create or replace function public.is_study_challenge_member(p_challenge_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.study_challenge_members member
    where member.challenge_id = p_challenge_id and member.user_id = auth.uid()
  );
$$;
revoke all on function public.is_study_challenge_member(uuid) from public;
grant execute on function public.is_study_challenge_member(uuid) to authenticated;

drop policy if exists "Challenge participants can view their challenge" on public.study_challenges;
create policy "Challenge participants can view their challenge"
  on public.study_challenges for select to authenticated
  using (public.is_study_challenge_member(id));

drop policy if exists "Challenge participants can view the roster" on public.study_challenge_members;
create policy "Challenge participants can view the roster"
  on public.study_challenge_members for select to authenticated
  using (public.is_study_challenge_member(challenge_id));

drop policy if exists "Challenge participants can view questions but never answer keys" on public.study_challenge_questions;
create policy "Challenge participants can view questions but never answer keys"
  on public.study_challenge_questions for select to authenticated
  using (exists (
    select 1 from public.study_challenges challenge
    where challenge.id = public.study_challenge_questions.challenge_id
      and public.is_study_challenge_member(challenge.id)
      and (challenge.status = 'finished' or (
        (select auth.uid()) = any(challenge.current_contestants)
        and exists (select 1 from public.study_challenge_members member
          where member.challenge_id = challenge.id and member.user_id = (select auth.uid()) and member.status <> 'withdrawn')
      ))
  ));

drop policy if exists "Students can view only their own challenge attempts" on public.study_challenge_attempts;
create policy "Students can view only their own challenge attempts"
  on public.study_challenge_attempts for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.study_challenge_answer_keys, public.study_challenge_ai_keys,
  public.study_challenge_tie_votes from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('study-challenge-sources', 'study-challenge-sources', false, 20971520, array['application/pdf']::text[])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Challenge owners can upload and view their source PDF" on storage.objects;
create policy "Challenge owners can upload and view their source PDF"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'study-challenge-sources'
    and exists (
      select 1 from public.study_challenges challenge
      where challenge.id::text = (storage.foldername(name))[1]
        and challenge.created_by = (select auth.uid())
        and challenge.status in ('draft', 'inviting', 'preparing', 'active', 'tie_pending', 'preparing_tie')
    )
  );

drop policy if exists "Challenge owners can upload source PDFs" on storage.objects;
create policy "Challenge owners can upload source PDFs"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'study-challenge-sources'
    and exists (
      select 1 from public.study_challenges challenge
      where challenge.id::text = (storage.foldername(name))[1]
        and challenge.created_by = (select auth.uid())
        and challenge.status = 'draft'
    )
  );

drop policy if exists "Challenge owners can remove source PDFs before completion" on storage.objects;
create policy "Challenge owners can remove source PDFs before completion"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'study-challenge-sources'
    and exists (
      select 1 from public.study_challenges challenge
      where challenge.id::text = (storage.foldername(name))[1]
        and challenge.created_by = (select auth.uid())
        and challenge.status in ('draft', 'inviting', 'cancelled')
    )
  );

create or replace function public.create_study_challenge_draft(
  p_topic text,
  p_source_name text,
  p_difficulty text,
  p_question_count integer,
  p_duration_seconds integer
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  new_id uuid;
  clean_topic text := trim(coalesce(p_topic, ''));
  clean_source text := trim(coalesce(p_source_name, ''));
begin
  if auth.uid() is null then raise exception 'Sign in to create a challenge.' using errcode = '42501'; end if;
  if char_length(clean_topic) < 2 or char_length(clean_topic) > 100 then
    raise exception 'Enter a topic between 2 and 100 characters.' using errcode = '22023';
  end if;
  if char_length(clean_source) < 1 or char_length(clean_source) > 255 then
    raise exception 'Choose a PDF with a valid file name.' using errcode = '22023';
  end if;
  if p_difficulty not in ('easy', 'medium', 'hard') or p_question_count not in (5, 10, 15)
     or p_duration_seconds not in (300, 600, 900) then
    raise exception 'Choose valid challenge settings.' using errcode = '22023';
  end if;
  insert into public.study_challenges(created_by, topic, source_name, source_path, difficulty, question_count, duration_seconds)
  values (auth.uid(), clean_topic, clean_source, gen_random_uuid()::text || '/source.pdf', p_difficulty, p_question_count, p_duration_seconds)
  returning id into new_id;
  update public.study_challenges set source_path = new_id::text || '/source.pdf' where id = new_id;
  insert into public.study_challenge_members(challenge_id, user_id, status, responded_at)
  values (new_id, auth.uid(), 'host', now());
  return new_id;
end;
$$;

create or replace function public.send_study_challenge_invites(p_challenge_id uuid, p_invited_user_ids uuid[])
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  challenge_row public.study_challenges%rowtype;
  friend_id uuid;
  host_name text;
begin
  if auth.uid() is null then raise exception 'Sign in to invite friends.' using errcode = '42501'; end if;
  select * into challenge_row from public.study_challenges where id = p_challenge_id for update;
  if not found or challenge_row.created_by <> auth.uid() or challenge_row.status <> 'draft' then
    raise exception 'This challenge is unavailable for invitations.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_invited_user_ids, 1), 0) < 1 or array_length(p_invited_user_ids, 1) > 4
     or (select count(distinct id) from unnest(p_invited_user_ids) as ids(id)) <> array_length(p_invited_user_ids, 1) then
    raise exception 'Invite between one and four friends.' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(p_invited_user_ids) as selected(id)
    where selected.id = auth.uid() or not exists (
      select 1 from public.student_friendships friendship
      where friendship.status = 'accepted'
        and least(friendship.requester_id, friendship.addressee_id) = least(auth.uid(), selected.id)
        and greatest(friendship.requester_id, friendship.addressee_id) = greatest(auth.uid(), selected.id)
    )
  ) then raise exception 'Challenges can be sent to accepted friends only.' using errcode = '42501'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'study-challenge-sources'
      and name = challenge_row.source_path)
     or not exists (select 1 from public.study_challenge_ai_keys where challenge_id = p_challenge_id) then
    raise exception 'Upload the challenge PDF and save a valid Gemini key before inviting friends.' using errcode = '22023';
  end if;
  select nickname into host_name from public.profiles where id = auth.uid();
  foreach friend_id in array p_invited_user_ids loop
    insert into public.study_challenge_members(challenge_id, user_id, status)
    values (p_challenge_id, friend_id, 'invited');
    insert into public.student_notifications(user_id, type, message)
    values (friend_id, 'challenge_invite', format('%s challenged you to %s. [challenge-invite:%s]', coalesce(host_name, 'A friend'), challenge_row.topic, p_challenge_id));
  end loop;
  update public.study_challenges set status = 'inviting', invite_expires_at = now() + interval '24 hours'
  where id = p_challenge_id;
  return p_challenge_id;
end;
$$;

create or replace function public.respond_to_study_challenge_invite(p_challenge_id uuid, p_accept boolean)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare challenge_row public.study_challenges%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in to respond to this challenge.' using errcode = '42501'; end if;
  select * into challenge_row from public.study_challenges where id = p_challenge_id for update;
  if not found or challenge_row.status <> 'inviting' or challenge_row.invite_expires_at <= now() then
    raise exception 'This challenge invitation has expired or is no longer available.' using errcode = '22023';
  end if;
  update public.study_challenge_members set status = case when p_accept then 'accepted' else 'declined' end,
    responded_at = now()
  where challenge_id = p_challenge_id and user_id = auth.uid() and status = 'invited';
  if not found then raise exception 'This invitation has already been answered.' using errcode = '22023'; end if;
  return p_challenge_id;
end;
$$;

create or replace function public.set_study_challenge_ready(p_challenge_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare challenge_status text;
begin
  if auth.uid() is null then raise exception 'Sign in before joining a challenge.' using errcode = '42501'; end if;
  select status into challenge_status from public.study_challenges where id = p_challenge_id for update;
  if challenge_status <> 'inviting' then raise exception 'This challenge is no longer in its lobby.' using errcode = '22023'; end if;
  update public.study_challenge_members set status = 'ready', ready_at = now()
  where challenge_id = p_challenge_id and user_id = auth.uid() and status in ('host', 'accepted');
  if not found then raise exception 'Accept the invitation before marking yourself ready.' using errcode = '42501'; end if;
  return true;
end;
$$;

create or replace function public.begin_study_challenge_preparation(p_challenge_id uuid)
returns table(topic text, source_name text, source_path text, difficulty text, question_count integer, duration_seconds integer, round_number integer)
language plpgsql security definer set search_path = ''
as $$
declare challenge_row public.study_challenges%rowtype; ready_count integer;
begin
  if auth.uid() is null then raise exception 'Sign in to start this challenge.' using errcode = '42501'; end if;
  select * into challenge_row from public.study_challenges where id = p_challenge_id for update;
  if not found or challenge_row.created_by <> auth.uid() or challenge_row.status <> 'inviting' then
    raise exception 'Only the challenger can start an open challenge.' using errcode = '42501';
  end if;
  select count(*) into ready_count from public.study_challenge_members
  where challenge_id = p_challenge_id and status = 'ready';
  if ready_count < 2 then raise exception 'At least one invited friend must accept and be ready.' using errcode = '22023'; end if;
  update public.study_challenges set status = 'preparing', current_round = 1,
    current_contestants = array(select user_id from public.study_challenge_members where challenge_id = p_challenge_id and status = 'ready')
  where id = p_challenge_id;
  update public.study_challenge_members set status = 'declined'
  where challenge_id = p_challenge_id and status in ('invited', 'accepted');
  update public.study_challenge_members set status = 'playing'
  where challenge_id = p_challenge_id and status = 'ready';
  return query select challenge_row.topic, challenge_row.source_name, challenge_row.source_path,
    challenge_row.difficulty, challenge_row.question_count, challenge_row.duration_seconds, 1;
end;
$$;

create or replace function public.begin_study_challenge_tie_preparation(p_challenge_id uuid)
returns table(topic text, source_name text, source_path text, difficulty text, question_count integer, duration_seconds integer, round_number integer, current_contestants uuid[])
language plpgsql security definer set search_path = ''
as $$
declare challenge_row public.study_challenges%rowtype; yes_count integer;
begin
  if auth.uid() is null then raise exception 'Sign in to continue this tie-break.' using errcode = '42501'; end if;
  select * into challenge_row from public.study_challenges where id = p_challenge_id for update;
  if not found or challenge_row.status <> 'tie_pending' or challenge_row.current_round >= 3
     or not (auth.uid() = any(challenge_row.current_contestants)) then
    raise exception 'This tie-break is unavailable.' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(challenge_row.current_contestants) as player(id)
    left join public.study_challenge_tie_votes vote on vote.challenge_id = p_challenge_id
      and vote.round_number = challenge_row.current_round and vote.user_id = player.id
    where vote.agrees is distinct from true) then
    raise exception 'Every tied player must agree before another round.' using errcode = '22023';
  end if;
  update public.study_challenges set status = 'preparing_tie' where id = p_challenge_id;
  return query select challenge_row.topic, challenge_row.source_name, challenge_row.source_path,
    challenge_row.difficulty, challenge_row.question_count, challenge_row.duration_seconds,
    challenge_row.current_round + 1, challenge_row.current_contestants;
end;
$$;

create or replace function public.vote_study_challenge_tie(p_challenge_id uuid, p_agrees boolean)
returns text
language plpgsql security definer set search_path = ''
as $$
declare challenge_row public.study_challenges%rowtype; votes_count integer; contestants_count integer;
begin
  if auth.uid() is null then raise exception 'Sign in to answer the tie-break request.' using errcode = '42501'; end if;
  select * into challenge_row from public.study_challenges where id = p_challenge_id for update;
  if not found or challenge_row.status <> 'tie_pending' or not (auth.uid() = any(challenge_row.current_contestants)) then
    raise exception 'You are not eligible to vote in this tie-break.' using errcode = '42501';
  end if;
  insert into public.study_challenge_tie_votes(challenge_id, round_number, user_id, agrees)
  values (p_challenge_id, challenge_row.current_round, auth.uid(), p_agrees)
  on conflict (challenge_id, round_number, user_id) do update set agrees = excluded.agrees, voted_at = now();
  if not p_agrees then
    update public.study_challenges set status = 'finished', winner_id = null, finished_at = now(), tie_vote_expires_at = null
    where id = p_challenge_id;
    perform public.finalize_study_challenge_rewards(p_challenge_id);
    return 'draw';
  end if;
  select count(*) into votes_count from public.study_challenge_tie_votes
  where challenge_id = p_challenge_id and round_number = challenge_row.current_round and agrees;
  contestants_count := cardinality(challenge_row.current_contestants);
  if votes_count = contestants_count then return 'all_yes'; end if;
  return 'waiting';
end;
$$;

create or replace function public.save_study_challenge_answers(p_challenge_id uuid, p_round_number integer, p_answers jsonb)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare challenge_row public.study_challenges%rowtype; question_count integer; answer jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to save challenge answers.' using errcode = '42501'; end if;
  select * into challenge_row from public.study_challenges where id = p_challenge_id for update;
  if not found or challenge_row.status <> 'active' or challenge_row.current_round <> p_round_number
     or now() < challenge_row.started_at or now() > challenge_row.deadline_at
     or not (auth.uid() = any(challenge_row.current_contestants)) then
    raise exception 'This challenge answer can no longer be changed.' using errcode = '42501';
  end if;
  question_count := challenge_row.question_count;
  if jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) > question_count then
    raise exception 'The saved answers do not match this challenge.' using errcode = '22023';
  end if;
  for answer in select value from jsonb_array_elements(p_answers) loop
    if answer <> 'null'::jsonb and (jsonb_typeof(answer) <> 'number' or (answer #>> '{}') !~ '^[0-3]$') then
      raise exception 'Choose a valid answer for each question.' using errcode = '22023';
    end if;
  end loop;
  insert into public.study_challenge_attempts(challenge_id, user_id, round_number, answers)
  values (p_challenge_id, auth.uid(), p_round_number, p_answers)
  on conflict (challenge_id, user_id, round_number) do update set answers = excluded.answers
    where public.study_challenge_attempts.submitted_at is null;
  return true;
end;
$$;

create or replace function public.finalize_study_challenge_rewards(p_challenge_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare member_row record; earned integer;
begin
  for member_row in
    select member.user_id, member.status, member.xp_awarded,
      coalesce(sum(attempt.score), 0)::integer as total_correct,
      bool_or(challenge.winner_id = member.user_id) as is_winner
    from public.study_challenge_members member
    join public.study_challenges challenge on challenge.id = member.challenge_id
    left join public.study_challenge_attempts attempt on attempt.challenge_id = member.challenge_id
      and attempt.user_id = member.user_id and attempt.submitted_at is not null
    where member.challenge_id = p_challenge_id
    group by member.user_id, member.status, member.xp_awarded, challenge.winner_id
  loop
    if member_row.status <> 'withdrawn' and member_row.xp_awarded = 0 then
      earned := member_row.total_correct * 5 + case when member_row.is_winner then 5 else 0 end;
      if earned > 0 then
        insert into public.student_rewards(user_id) values (member_row.user_id) on conflict (user_id) do nothing;
        update public.student_rewards set xp = xp + earned,
          level = greatest(level, floor((xp + earned) / 100.0)::integer + 1)
        where user_id = member_row.user_id;
      end if;
      update public.study_challenge_members set xp_awarded = earned
      where challenge_id = p_challenge_id and user_id = member_row.user_id;
    end if;
  end loop;
  update public.study_challenge_members member set final_score = totals.score
  from (
    select attempt.user_id, coalesce(sum(attempt.score), 0)::integer as score
    from public.study_challenge_attempts attempt where attempt.challenge_id = p_challenge_id
    group by attempt.user_id
  ) totals
  where member.challenge_id = p_challenge_id and member.user_id = totals.user_id;
end;
$$;

create or replace function public.resolve_study_challenge_round(p_challenge_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare challenge_row public.study_challenges%rowtype; pending_count integer; winner_count integer; active_count integer; best_score integer; sole_user uuid; tied_users uuid[];
begin
  select * into challenge_row from public.study_challenges where id = p_challenge_id for update;
  if not found or challenge_row.status <> 'active' then return 'not_active'; end if;
  if now() < challenge_row.deadline_at and exists (
    select 1 from unnest(challenge_row.current_contestants) as player(id)
    join public.study_challenge_members member on member.challenge_id = p_challenge_id and member.user_id = player.id
    left join public.study_challenge_attempts attempt on attempt.challenge_id = p_challenge_id
      and attempt.user_id = player.id and attempt.round_number = challenge_row.current_round and attempt.submitted_at is not null
    where member.status <> 'withdrawn' and attempt.user_id is null
  ) then return 'waiting'; end if;

  if now() >= challenge_row.deadline_at then
    insert into public.study_challenge_attempts(challenge_id, user_id, round_number, answers, score, submitted_at)
    select p_challenge_id, player.id, challenge_row.current_round, coalesce(draft.answers, '[]'::jsonb),
      (select count(*)::integer from jsonb_array_elements(coalesce(draft.answers, '[]'::jsonb)) with ordinality answer(value, ordinal)
       join public.study_challenge_answer_keys answer_key on answer_key.challenge_id = p_challenge_id
        and answer_key.round_number = challenge_row.current_round and answer_key.question_index = answer.ordinal - 1
       where answer.value = to_jsonb(answer_key.correct_index)), now()
    from unnest(challenge_row.current_contestants) as player(id)
    join public.study_challenge_members member on member.challenge_id = p_challenge_id and member.user_id = player.id
    left join public.study_challenge_attempts draft on draft.challenge_id = p_challenge_id
      and draft.user_id = player.id and draft.round_number = challenge_row.current_round
    where member.status <> 'withdrawn' and (draft.user_id is null or draft.submitted_at is null)
    on conflict (challenge_id, user_id, round_number) do update
      set score = excluded.score, submitted_at = excluded.submitted_at;
    update public.study_challenge_members set status = 'submitted'
    where challenge_id = p_challenge_id and user_id = any(challenge_row.current_contestants) and status <> 'withdrawn';
  end if;

  select count(*) into active_count from public.study_challenge_members
  where challenge_id = p_challenge_id and user_id = any(challenge_row.current_contestants) and status <> 'withdrawn';
  if active_count = 0 then
    update public.study_challenges set status = 'finished', winner_id = null, finished_at = now() where id = p_challenge_id;
    perform public.finalize_study_challenge_rewards(p_challenge_id);
    return 'draw';
  end if;
  if active_count = 1 then
    select user_id into sole_user from public.study_challenge_members
      where challenge_id = p_challenge_id and user_id = any(challenge_row.current_contestants) and status <> 'withdrawn' limit 1;
    update public.study_challenges set status = 'finished', winner_id = sole_user, finished_at = now(), tie_vote_expires_at = null where id = p_challenge_id;
    perform public.finalize_study_challenge_rewards(p_challenge_id);
    return 'finished';
  end if;
  select max(attempt.score) into best_score
  from public.study_challenge_attempts attempt
  join public.study_challenge_members member on member.challenge_id = attempt.challenge_id and member.user_id = attempt.user_id
  where attempt.challenge_id = p_challenge_id and attempt.round_number = challenge_row.current_round
    and member.status <> 'withdrawn';
  select array_agg(attempt.user_id order by attempt.user_id) into tied_users
  from public.study_challenge_attempts attempt
  join public.study_challenge_members member on member.challenge_id = attempt.challenge_id and member.user_id = attempt.user_id
  where attempt.challenge_id = p_challenge_id and attempt.round_number = challenge_row.current_round
    and attempt.score = best_score and member.status <> 'withdrawn';
  select count(*) into winner_count from unnest(tied_users);
  if winner_count = 1 then
    update public.study_challenges set status = 'finished', winner_id = tied_users[1], finished_at = now(), tie_vote_expires_at = null where id = p_challenge_id;
    perform public.finalize_study_challenge_rewards(p_challenge_id);
    return 'finished';
  elsif challenge_row.current_round < 3 then
    update public.study_challenges set status = 'tie_pending', current_contestants = tied_users,
      tie_vote_expires_at = now() + interval '10 minutes' where id = p_challenge_id;
    return 'tie_pending';
  else
    update public.study_challenges set status = 'finished', winner_id = null, finished_at = now(), tie_vote_expires_at = null where id = p_challenge_id;
    perform public.finalize_study_challenge_rewards(p_challenge_id);
    return 'draw';
  end if;
end;
$$;

create or replace function public.submit_study_challenge_round(p_challenge_id uuid, p_answers jsonb)
returns text
language plpgsql security definer set search_path = ''
as $$
declare challenge_row public.study_challenges%rowtype; answer jsonb; correct_count integer;
  effective_answers jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to submit this challenge.' using errcode = '42501'; end if;
  select * into challenge_row from public.study_challenges where id = p_challenge_id for update;
  if not found or challenge_row.status <> 'active' or not (auth.uid() = any(challenge_row.current_contestants)) then
    raise exception 'This challenge round is no longer active for you.' using errcode = '42501';
  end if;
  if now() < challenge_row.started_at then raise exception 'The shared countdown has not finished.' using errcode = '22023'; end if;
  if now() > challenge_row.deadline_at then return public.resolve_study_challenge_round(p_challenge_id); end if;
  effective_answers := p_answers;
  if effective_answers is null then
    select attempt.answers into effective_answers from public.study_challenge_attempts attempt
    where attempt.challenge_id = p_challenge_id and attempt.user_id = auth.uid() and attempt.round_number = challenge_row.current_round;
  end if;
  effective_answers := coalesce(effective_answers, '[]'::jsonb);
  if jsonb_typeof(effective_answers) <> 'array' or jsonb_array_length(effective_answers) > challenge_row.question_count then
    raise exception 'The submitted answers do not match this exam.' using errcode = '22023';
  end if;
  for answer in select value from jsonb_array_elements(effective_answers) loop
    if answer <> 'null'::jsonb and (jsonb_typeof(answer) <> 'number' or (answer #>> '{}') !~ '^[0-3]$') then
      raise exception 'Choose a valid answer for each question.' using errcode = '22023';
    end if;
  end loop;
  select count(*)::integer into correct_count
  from jsonb_array_elements(effective_answers) with ordinality answer_row(value, ordinal)
  join public.study_challenge_answer_keys answer_key on answer_key.challenge_id = p_challenge_id
    and answer_key.round_number = challenge_row.current_round and answer_key.question_index = answer_row.ordinal - 1
  where answer_row.value = to_jsonb(answer_key.correct_index);
  insert into public.study_challenge_attempts(challenge_id, user_id, round_number, answers, score, submitted_at)
  values (p_challenge_id, auth.uid(), challenge_row.current_round, effective_answers, correct_count, now())
  on conflict (challenge_id, user_id, round_number) do update
    set answers = excluded.answers, score = excluded.score, submitted_at = excluded.submitted_at
    where public.study_challenge_attempts.submitted_at is null;
  update public.study_challenge_members set status = 'submitted'
  where challenge_id = p_challenge_id and user_id = auth.uid() and status <> 'withdrawn';
  return public.resolve_study_challenge_round(p_challenge_id);
end;
$$;

create or replace function public.leave_study_challenge(p_challenge_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare challenge_row public.study_challenges%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in before leaving a challenge.' using errcode = '42501'; end if;
  select * into challenge_row from public.study_challenges where id = p_challenge_id for update;
  if not found or challenge_row.status not in ('inviting', 'preparing', 'active', 'tie_pending', 'preparing_tie') then
    raise exception 'This challenge can no longer be left.' using errcode = '22023';
  end if;
  update public.study_challenge_members set status = 'withdrawn'
  where challenge_id = p_challenge_id and user_id = auth.uid() and status not in ('declined', 'withdrawn');
  if not found then raise exception 'You are not an active challenge participant.' using errcode = '42501'; end if;
  if challenge_row.status = 'active' then return public.resolve_study_challenge_round(p_challenge_id); end if;
  if challenge_row.status = 'tie_pending' then
    if (select count(*) from public.study_challenge_members
        where challenge_id = p_challenge_id and user_id = any(challenge_row.current_contestants) and status <> 'withdrawn') = 1 then
      update public.study_challenges set status = 'finished',
        winner_id = (select user_id from public.study_challenge_members
          where challenge_id = p_challenge_id and user_id = any(challenge_row.current_contestants) and status <> 'withdrawn' limit 1),
        finished_at = now(), tie_vote_expires_at = null
      where id = p_challenge_id;
      perform public.finalize_study_challenge_rewards(p_challenge_id);
      return 'finished';
    elsif (select count(*) from public.study_challenge_members
        where challenge_id = p_challenge_id and user_id = any(challenge_row.current_contestants) and status <> 'withdrawn') = 0 then
      update public.study_challenges set status = 'finished', winner_id = null, finished_at = now(), tie_vote_expires_at = null
      where id = p_challenge_id;
      perform public.finalize_study_challenge_rewards(p_challenge_id);
      return 'draw';
    end if;
  end if;
  return 'withdrawn';
end;
$$;

create or replace function public.cancel_study_challenge(p_challenge_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Sign in to cancel this challenge.' using errcode = '42501'; end if;
  update public.study_challenges set status = 'cancelled', finished_at = now()
  where id = p_challenge_id and created_by = auth.uid() and status in ('draft', 'inviting');
  if not found then raise exception 'Only the challenger can cancel before the exam begins.' using errcode = '42501'; end if;
  update public.study_challenge_members set status = 'declined'
  where challenge_id = p_challenge_id and status = 'invited';
  update public.student_notifications notification set is_read = true
  where notification.type = 'challenge_invite'
    and position(format('[challenge-invite:%s]', p_challenge_id) in notification.message) > 0;
  return true;
end;
$$;

create or replace function public.get_study_challenge_roster(p_challenge_id uuid)
returns table(user_id uuid, nickname text, avatar_id integer, status text, final_score integer, xp_awarded integer, is_winner boolean)
language sql stable security definer set search_path = ''
as $$
  select member.user_id, profile.nickname, profile.avatar_id, member.status,
    case when challenge.status = 'finished' then member.final_score else null end,
    case when challenge.status = 'finished' then member.xp_awarded else null end,
    coalesce(challenge.winner_id = member.user_id, false)
  from public.study_challenges challenge
  join public.study_challenge_members viewer on viewer.challenge_id = challenge.id and viewer.user_id = auth.uid()
  join public.study_challenge_members member on member.challenge_id = challenge.id
  join public.profiles profile on profile.id = member.user_id
  where challenge.id = p_challenge_id
  order by case when member.user_id = challenge.created_by then 0 else 1 end, profile.nickname;
$$;

create or replace function public.get_study_challenge_review(p_challenge_id uuid)
returns table(round_number integer, question_index integer, question text, options jsonb,
  correct_index integer, explanation text, selected_index integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.study_challenge_members member
    where member.challenge_id = p_challenge_id and member.user_id = auth.uid()
  ) then raise exception 'You are not a participant in this challenge.' using errcode = '42501'; end if;
  if not exists (select 1 from public.study_challenges challenge
    where challenge.id = p_challenge_id and challenge.status = 'finished') then
    raise exception 'Answer review is available after the challenge ends.' using errcode = '22023';
  end if;
  return query
    select question.round_number, question.question_index, question.question, question.options,
      answer.correct_index, answer.explanation,
      case when attempt.answers is not null and jsonb_array_length(attempt.answers) > question.question_index
        and jsonb_typeof(attempt.answers -> question.question_index) = 'number'
        then (attempt.answers ->> question.question_index)::integer else null end
    from public.study_challenge_questions question
    join public.study_challenge_answer_keys answer using (challenge_id, round_number, question_index)
    left join public.study_challenge_attempts attempt on attempt.challenge_id = question.challenge_id
      and attempt.user_id = auth.uid() and attempt.round_number = question.round_number
    where question.challenge_id = p_challenge_id
    order by question.round_number, question.question_index;
end;
$$;

create or replace function public.expire_study_challenges()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare changed integer := 0; challenge_row record;
begin
  for challenge_row in select id from public.study_challenges where status = 'active' and deadline_at <= now() loop
    perform public.resolve_study_challenge_round(challenge_row.id);
    changed := changed + 1;
  end loop;
  with expired as (
    update public.study_challenges set status = 'expired', finished_at = now()
    where status = 'inviting' and invite_expires_at <= now()
    returning id
  )
  update public.study_challenge_members member set status = 'declined'
  where member.challenge_id in (select id from expired) and member.status = 'invited';
  get diagnostics changed = row_count;
  update public.student_notifications notification set is_read = true
  where notification.type = 'challenge_invite'
    and exists (select 1 from public.study_challenges challenge
      where challenge.status = 'expired'
        and position(format('[challenge-invite:%s]', challenge.id) in notification.message) > 0);
  update public.study_challenges set status = 'expired', finished_at = now()
  where status = 'draft' and created_at < now() - interval '24 hours';
  get diagnostics changed = row_count;
  for challenge_row in select id from public.study_challenges where status = 'tie_pending' and tie_vote_expires_at <= now() loop
    update public.study_challenges set status = 'finished', winner_id = null, finished_at = now(), tie_vote_expires_at = null
    where id = challenge_row.id;
    perform public.finalize_study_challenge_rewards(challenge_row.id);
    changed := changed + 1;
  end loop;
  return changed;
end;
$$;

revoke all on function public.create_study_challenge_draft(text, text, text, integer, integer) from public;
revoke all on function public.send_study_challenge_invites(uuid, uuid[]) from public;
revoke all on function public.respond_to_study_challenge_invite(uuid, boolean) from public;
revoke all on function public.set_study_challenge_ready(uuid) from public;
revoke all on function public.begin_study_challenge_preparation(uuid) from public;
revoke all on function public.begin_study_challenge_tie_preparation(uuid) from public;
revoke all on function public.vote_study_challenge_tie(uuid, boolean) from public;
revoke all on function public.save_study_challenge_answers(uuid, integer, jsonb) from public;
revoke all on function public.finalize_study_challenge_rewards(uuid) from public;
revoke all on function public.resolve_study_challenge_round(uuid) from public;
revoke all on function public.submit_study_challenge_round(uuid, jsonb) from public;
revoke all on function public.leave_study_challenge(uuid) from public;
revoke all on function public.cancel_study_challenge(uuid) from public;
revoke all on function public.get_study_challenge_roster(uuid) from public;
revoke all on function public.get_study_challenge_review(uuid) from public;
revoke all on function public.expire_study_challenges() from public;

grant execute on function public.create_study_challenge_draft(text, text, text, integer, integer) to authenticated;
grant execute on function public.send_study_challenge_invites(uuid, uuid[]) to authenticated;
grant execute on function public.respond_to_study_challenge_invite(uuid, boolean) to authenticated;
grant execute on function public.set_study_challenge_ready(uuid) to authenticated;
grant execute on function public.begin_study_challenge_preparation(uuid) to authenticated;
grant execute on function public.begin_study_challenge_tie_preparation(uuid) to authenticated;
grant execute on function public.vote_study_challenge_tie(uuid, boolean) to authenticated;
grant execute on function public.save_study_challenge_answers(uuid, integer, jsonb) to authenticated;
grant execute on function public.submit_study_challenge_round(uuid, jsonb) to authenticated;
grant execute on function public.leave_study_challenge(uuid) to authenticated;
grant execute on function public.cancel_study_challenge(uuid) to authenticated;
grant execute on function public.get_study_challenge_roster(uuid) to authenticated;
grant execute on function public.get_study_challenge_review(uuid) to authenticated;
grant execute on function public.expire_study_challenges() to service_role;
grant execute on function public.finalize_study_challenge_rewards(uuid) to service_role;
grant execute on function public.resolve_study_challenge_round(uuid) to service_role;

do $$
declare table_name text;
begin
  foreach table_name in array array['study_challenges', 'study_challenge_members', 'study_challenge_questions'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    exception when duplicate_object then null;
    end;
  end loop;
end;
$$;

notify pgrst, 'reload schema';

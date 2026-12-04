-- A lost browser-to-AI-server connection must not leave a challenge stuck in
-- preparation. A stale attempt returns to its lobby and can be started again.

alter table public.study_challenges
  add column if not exists preparation_started_at timestamptz;

update public.study_challenges
set preparation_started_at = coalesce(started_at, created_at)
where status in ('preparing', 'preparing_tie') and preparation_started_at is null;

create or replace function public.begin_study_challenge_preparation(p_challenge_id uuid)
returns table(topic text, source_name text, source_path text, difficulty text,
  question_count integer, duration_seconds integer, round_number integer)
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
    preparation_started_at = now(), current_contestants = array(
      select user_id from public.study_challenge_members where challenge_id = p_challenge_id and status = 'ready')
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
returns table(topic text, source_name text, source_path text, difficulty text,
  question_count integer, duration_seconds integer, round_number integer, current_contestants uuid[])
language plpgsql security definer set search_path = ''
as $$
declare challenge_row public.study_challenges%rowtype;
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
  update public.study_challenges set status = 'preparing_tie', preparation_started_at = now()
  where id = p_challenge_id;
  return query select challenge_row.topic, challenge_row.source_name, challenge_row.source_path,
    challenge_row.difficulty, challenge_row.question_count, challenge_row.duration_seconds,
    challenge_row.current_round + 1, challenge_row.current_contestants;
end;
$$;

create or replace function public.recover_study_challenge_preparation_internal(p_challenge_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare challenge_row public.study_challenges%rowtype; retry_round integer;
begin
  select * into challenge_row from public.study_challenges where id = p_challenge_id for update;
  if not found or challenge_row.status not in ('preparing', 'preparing_tie') then return 'not_preparing'; end if;
  if challenge_row.preparation_started_at is null
     or challenge_row.preparation_started_at > now() - interval '5 minutes' then
    return 'still_preparing';
  end if;

  if challenge_row.status = 'preparing_tie' then
    retry_round := challenge_row.current_round + 1;
    delete from public.study_challenge_questions
      where challenge_id = p_challenge_id and round_number = retry_round;
    update public.study_challenge_members set status = 'submitted'
      where challenge_id = p_challenge_id and user_id = any(challenge_row.current_contestants) and status = 'playing';
    update public.study_challenges set status = 'tie_pending', preparation_started_at = null
      where id = p_challenge_id;
  else
    delete from public.study_challenge_questions where challenge_id = p_challenge_id and round_number = 1;
    update public.study_challenge_members set status = 'ready'
      where challenge_id = p_challenge_id and user_id = any(challenge_row.current_contestants) and status = 'playing';
    update public.study_challenges set status = 'inviting', current_contestants = '{}',
      started_at = null, deadline_at = null, preparation_started_at = null
      where id = p_challenge_id;
  end if;
  return 'recovered';
end;
$$;

create or replace function public.recover_study_challenge_preparation(p_challenge_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare owner_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to recover this challenge.' using errcode = '42501'; end if;
  select created_by into owner_id from public.study_challenges where id = p_challenge_id;
  if not found or owner_id <> auth.uid() then raise exception 'Only the challenger can recover this preparation.' using errcode = '42501'; end if;
  return public.recover_study_challenge_preparation_internal(p_challenge_id);
end;
$$;

create or replace function public.recover_stale_study_challenges()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare challenge_row record; recovered integer := 0;
begin
  for challenge_row in
    select id from public.study_challenges
    where status in ('preparing', 'preparing_tie')
      and preparation_started_at <= now() - interval '5 minutes'
  loop
    if public.recover_study_challenge_preparation_internal(challenge_row.id) = 'recovered' then
      recovered := recovered + 1;
    end if;
  end loop;
  return recovered;
end;
$$;

revoke all on function public.begin_study_challenge_preparation(uuid) from public;
revoke all on function public.begin_study_challenge_tie_preparation(uuid) from public;
revoke all on function public.recover_study_challenge_preparation_internal(uuid) from public, anon, authenticated;
revoke all on function public.recover_study_challenge_preparation(uuid) from public;
revoke all on function public.recover_stale_study_challenges() from public;
grant execute on function public.begin_study_challenge_preparation(uuid) to authenticated;
grant execute on function public.begin_study_challenge_tie_preparation(uuid) to authenticated;
grant execute on function public.recover_study_challenge_preparation(uuid) to authenticated;
grant execute on function public.recover_study_challenge_preparation_internal(uuid) to service_role;
grant execute on function public.recover_stale_study_challenges() to service_role;

notify pgrst, 'reload schema';

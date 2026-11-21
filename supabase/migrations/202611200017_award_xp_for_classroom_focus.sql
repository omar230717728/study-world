-- Award one XP per complete focused minute in persistent class rooms.
-- A per-day seconds/XP ledger makes pauses, resumes, retries, and timer segments
-- accumulate safely without creating one database row per minute.

alter table public.student_progress_days
  add column if not exists shared_focus_seconds integer not null default 0,
  add column if not exists shared_focus_xp_awarded integer not null default 0;

alter table public.student_progress_days
  drop constraint if exists student_progress_days_shared_focus_seconds_check;
alter table public.student_progress_days
  add constraint student_progress_days_shared_focus_seconds_check
  check (shared_focus_seconds >= 0);

alter table public.student_progress_days
  drop constraint if exists student_progress_days_shared_focus_xp_awarded_check;
alter table public.student_progress_days
  add constraint student_progress_days_shared_focus_xp_awarded_check
  check (
    shared_focus_xp_awarded >= 0
    and shared_focus_xp_awarded <= shared_focus_seconds / 60
  );

-- If a focus timer is active during this migration, count its already-saved
-- segment on the next heartbeat or stop. Completed sessions cannot be
-- distinguished from older Study Together time in the existing daily total.
update public.student_progress_days
set shared_focus_seconds = greatest(shared_focus_seconds, active_focus_seconds)
where active_focus_token is not null
  and shared_focus_xp_awarded = 0;

create or replace function public.apply_shared_room_focus_seconds(
  p_user_id uuid,
  p_activity_date date,
  p_seconds integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shared_seconds integer;
  v_awarded_xp integer;
  v_updated_seconds integer;
  v_new_xp integer;
begin
  if p_seconds is null or p_seconds <= 0 then
    return 0;
  end if;

  select shared_focus_seconds, shared_focus_xp_awarded
    into v_shared_seconds, v_awarded_xp
  from public.student_progress_days
  where user_id = p_user_id and activity_date = p_activity_date
  for update;

  if not found then
    raise exception 'Daily focus progress is unavailable.' using errcode = 'P0002';
  end if;

  v_updated_seconds := v_shared_seconds + p_seconds;
  v_new_xp := greatest(0, v_updated_seconds / 60 - v_awarded_xp);

  update public.student_progress_days
  set focused_seconds = focused_seconds + p_seconds,
      shared_focus_seconds = v_updated_seconds,
      shared_focus_xp_awarded = v_awarded_xp + v_new_xp
  where user_id = p_user_id and activity_date = p_activity_date;

  if v_new_xp > 0 then
    insert into public.student_rewards(user_id)
    values (p_user_id)
    on conflict (user_id) do nothing;

    update public.student_rewards
    set xp = xp + v_new_xp,
        level = greatest(level, floor((xp + v_new_xp) / 100.0)::integer + 1)
    where user_id = p_user_id;
  end if;

  return v_new_xp;
end;
$$;

revoke all on function public.apply_shared_room_focus_seconds(uuid, date, integer) from public;

create or replace function public.start_shared_room_focus(
  p_space_id bigint,
  p_timezone text default 'UTC'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_timezone text;
  v_today date;
  v_now timestamptz;
  v_existing public.student_progress_days%rowtype;
  v_token uuid := gen_random_uuid();
  v_final_seconds integer;
begin
  if v_user_id is null then
    raise exception 'Sign in before starting a study timer.' using errcode = '42501';
  end if;
  if not public.is_study_space_member(p_space_id) then
    raise exception 'Join this room before starting its study timer.' using errcode = '42501';
  end if;

  select name into v_timezone
  from pg_catalog.pg_timezone_names
  where name = p_timezone;
  v_timezone := coalesce(v_timezone, 'UTC');
  v_now := clock_timestamp();
  v_today := (v_now at time zone v_timezone)::date;

  select * into v_existing
  from public.student_progress_days
  where user_id = v_user_id and active_focus_token is not null
  for update;

  if found then
    v_now := clock_timestamp();
    if v_existing.active_focus_heartbeat_at > v_now - interval '300 seconds' then
      raise exception 'A study timer is already active in another tab.' using errcode = '55000';
    end if;

    v_final_seconds := greatest(0, least(300,
      floor(extract(epoch from (v_now - v_existing.active_focus_heartbeat_at)) + 0.5)::integer
    ));
    perform public.apply_shared_room_focus_seconds(
      v_user_id, v_existing.activity_date, v_final_seconds
    );
    update public.student_progress_days
    set active_focus_token = null,
        active_focus_space_id = null,
        active_focus_heartbeat_at = null,
        active_focus_seconds = 0
    where user_id = v_user_id
      and activity_date = v_existing.activity_date;
  end if;

  insert into public.student_progress_days(user_id, activity_date)
  values (v_user_id, v_today)
  on conflict (user_id, activity_date) do nothing;

  update public.student_progress_days
  set active_focus_token = v_token,
      active_focus_space_id = p_space_id,
      active_focus_heartbeat_at = clock_timestamp(),
      active_focus_seconds = 0
  where user_id = v_user_id
    and activity_date = v_today;

  return v_token;
end;
$$;

revoke all on function public.start_shared_room_focus(bigint, text) from public;
grant execute on function public.start_shared_room_focus(bigint, text) to authenticated;

create or replace function public.heartbeat_shared_room_focus(p_token uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_progress public.student_progress_days%rowtype;
  v_now timestamptz;
  v_delta integer;
begin
  if v_user_id is null then
    raise exception 'Sign in to continue your study timer.' using errcode = '42501';
  end if;

  select * into v_progress
  from public.student_progress_days
  where user_id = v_user_id and active_focus_token = p_token
  for update;
  if not found then
    raise exception 'This study timer has expired. Start it again to continue.' using errcode = '55000';
  end if;

  v_now := clock_timestamp();
  if v_progress.active_focus_heartbeat_at < v_now - interval '300 seconds' then
    raise exception 'The study timer lost its connection. Start it again to continue.' using errcode = '55000';
  end if;

  v_delta := greatest(0, least(300,
    floor(extract(epoch from (v_now - v_progress.active_focus_heartbeat_at)) + 0.5)::integer
  ));
  perform public.apply_shared_room_focus_seconds(
    v_user_id, v_progress.activity_date, v_delta
  );

  update public.student_progress_days
  set active_focus_seconds = active_focus_seconds + v_delta,
      active_focus_heartbeat_at = v_now
  where user_id = v_user_id
    and activity_date = v_progress.activity_date;

  return v_progress.active_focus_seconds + v_delta;
end;
$$;

revoke all on function public.heartbeat_shared_room_focus(uuid) from public;
grant execute on function public.heartbeat_shared_room_focus(uuid) to authenticated;

create or replace function public.stop_shared_room_focus(p_token uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_progress public.student_progress_days%rowtype;
  v_now timestamptz;
  v_delta integer;
  v_total integer;
begin
  if v_user_id is null then
    raise exception 'Sign in to save your study time.' using errcode = '42501';
  end if;

  select * into v_progress
  from public.student_progress_days
  where user_id = v_user_id and active_focus_token = p_token
  for update;
  if not found then
    return 0;
  end if;

  v_now := clock_timestamp();
  v_delta := greatest(0, least(300,
    floor(extract(epoch from (v_now - v_progress.active_focus_heartbeat_at)) + 0.5)::integer
  ));
  v_total := v_progress.active_focus_seconds + v_delta;

  perform public.apply_shared_room_focus_seconds(
    v_user_id, v_progress.activity_date, v_delta
  );
  update public.student_progress_days
  set active_focus_token = null,
      active_focus_space_id = null,
      active_focus_heartbeat_at = null,
      active_focus_seconds = 0
  where user_id = v_user_id
    and activity_date = v_progress.activity_date;

  return v_total;
end;
$$;

revoke all on function public.stop_shared_room_focus(uuid) from public;
grant execute on function public.stop_shared_room_focus(uuid) to authenticated;

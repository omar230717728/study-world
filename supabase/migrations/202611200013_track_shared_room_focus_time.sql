-- Track the newer shared-classroom timer in the existing one-row-per-day
-- progress aggregate. Heartbeats update that daily row rather than creating
-- one database record per timer interval.

alter table public.student_progress_days
  add column if not exists active_focus_token uuid,
  add column if not exists active_focus_space_id bigint,
  add column if not exists active_focus_heartbeat_at timestamptz,
  add column if not exists active_focus_seconds integer not null default 0;

alter table public.student_progress_days
  drop constraint if exists student_progress_days_active_focus_seconds_check;
alter table public.student_progress_days
  add constraint student_progress_days_active_focus_seconds_check
  check (active_focus_seconds >= 0);

create unique index if not exists student_progress_days_one_active_focus_per_user_idx
  on public.student_progress_days(user_id)
  where active_focus_token is not null;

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
  v_now timestamptz := now();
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
  v_today := (v_now at time zone v_timezone)::date;

  select * into v_existing
  from public.student_progress_days
  where user_id = v_user_id and active_focus_token is not null
  for update;

  if found then
    if v_existing.active_focus_heartbeat_at > v_now - interval '90 seconds' then
      raise exception 'A study timer is already active in another tab.' using errcode = '55000';
    end if;

    v_final_seconds := greatest(0, least(75,
      floor(extract(epoch from (v_now - v_existing.active_focus_heartbeat_at)))::integer
    ));
    update public.student_progress_days
    set focused_seconds = focused_seconds + v_final_seconds,
        active_focus_token = null,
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
      active_focus_heartbeat_at = v_now,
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
  v_now timestamptz := now();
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
  if v_progress.active_focus_heartbeat_at < v_now - interval '90 seconds' then
    raise exception 'The study timer lost its connection. Start it again to continue.' using errcode = '55000';
  end if;

  v_delta := greatest(0, least(75,
    floor(extract(epoch from (v_now - v_progress.active_focus_heartbeat_at)))::integer
  ));

  update public.student_progress_days
  set focused_seconds = focused_seconds + v_delta,
      active_focus_seconds = active_focus_seconds + v_delta,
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
  v_now timestamptz := now();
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

  v_delta := greatest(0, least(75,
    floor(extract(epoch from (v_now - v_progress.active_focus_heartbeat_at)))::integer
  ));
  v_total := v_progress.active_focus_seconds + v_delta;

  update public.student_progress_days
  set focused_seconds = focused_seconds + v_delta,
      active_focus_token = null,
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

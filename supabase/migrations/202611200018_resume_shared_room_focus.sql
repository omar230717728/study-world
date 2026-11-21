-- Let the same page resume its existing focus token after a temporary
-- connection interruption, while keeping one active timer per account.

drop function if exists public.start_shared_room_focus(bigint, text);

create function public.start_shared_room_focus(
  p_space_id bigint,
  p_timezone text default 'UTC',
  p_resume_token uuid default null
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

    if v_existing.active_focus_token = p_resume_token
      and v_existing.active_focus_space_id = p_space_id
      and v_existing.active_focus_heartbeat_at > v_now - interval '300 seconds' then
      v_final_seconds := greatest(0, least(300,
        floor(extract(epoch from (v_now - v_existing.active_focus_heartbeat_at)) + 0.5)::integer
      ));
      perform public.apply_shared_room_focus_seconds(
        v_user_id, v_existing.activity_date, v_final_seconds
      );
      update public.student_progress_days
      set active_focus_seconds = active_focus_seconds + v_final_seconds,
          active_focus_heartbeat_at = v_now
      where user_id = v_user_id
        and activity_date = v_existing.activity_date;
      return v_existing.active_focus_token;
    end if;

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

revoke all on function public.start_shared_room_focus(bigint, text, uuid) from public;
grant execute on function public.start_shared_room_focus(bigint, text, uuid) to authenticated;

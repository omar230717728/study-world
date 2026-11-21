-- Compact progress data for the Study World dashboard.
-- A learner has at most one row per day; visits and completed focus time share it.
create table if not exists public.student_progress_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_date date not null,
  focused_seconds integer not null default 0 check (focused_seconds >= 0),
  primary key (user_id, activity_date)
);

alter table public.student_progress_days enable row level security;
grant select on public.student_progress_days to authenticated;

drop policy if exists "Students can view their own progress days"
  on public.student_progress_days;
create policy "Students can view their own progress days"
  on public.student_progress_days for select to authenticated
  using (user_id = (select auth.uid()));

-- Keep the stored level in sync as XP grows, without ever taking away a level.
create or replace function public.keep_student_level_in_sync()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.level := greatest(old.level, new.level, floor(new.xp / 100.0)::integer + 1);
  else
    new.level := greatest(new.level, floor(new.xp / 100.0)::integer + 1);
  end if;
  return new;
end;
$$;

revoke all on function public.keep_student_level_in_sync() from public;

drop trigger if exists keep_student_level_in_sync_before_write on public.student_rewards;
create trigger keep_student_level_in_sync_before_write
  before insert or update of xp, level on public.student_rewards
  for each row execute function public.keep_student_level_in_sync();

update public.student_rewards
set level = greatest(level, floor(xp / 100.0)::integer + 1)
where level < floor(xp / 100.0)::integer + 1;

create or replace function public.record_student_visit(p_timezone text default 'UTC')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_timezone text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to record your progress.' using errcode = '42501';
  end if;

  select name into v_timezone
  from pg_catalog.pg_timezone_names
  where name = p_timezone;
  v_timezone := coalesce(v_timezone, 'UTC');

  insert into public.student_progress_days(user_id, activity_date)
  values (auth.uid(), (now() at time zone v_timezone)::date)
  on conflict (user_id, activity_date) do nothing;
end;
$$;

revoke all on function public.record_student_visit(text) from public;
grant execute on function public.record_student_visit(text) to authenticated;

-- Call this instead of stop_study_session from the app. It preserves that
-- function's reward result while adding its server-verified seconds to one
-- daily aggregate row, without storing a separate activity event.
create or replace function public.finish_study_session_for_progress(p_timezone text default 'UTC')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  stopped_result jsonb;
  seconds_studied integer;
  v_timezone text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to finish your study session.' using errcode = '42501';
  end if;

  select name into v_timezone
  from pg_catalog.pg_timezone_names
  where name = p_timezone;
  v_timezone := coalesce(v_timezone, 'UTC');

  select to_jsonb(stopped_row)
    into stopped_result
  from public.stop_study_session() as stopped_row;

  if stopped_result is null then
    return '{}'::jsonb;
  end if;

  seconds_studied := greatest(0, coalesce((stopped_result ->> 'studied_seconds')::integer, 0));
  if seconds_studied > 0 then
  insert into public.student_progress_days(user_id, activity_date, focused_seconds)
    values (auth.uid(), (now() at time zone v_timezone)::date, seconds_studied)
    on conflict (user_id, activity_date) do update
      set focused_seconds = public.student_progress_days.focused_seconds + excluded.focused_seconds;
  end if;

  return stopped_result;
end;
$$;

revoke all on function public.finish_study_session_for_progress(text) from public;
grant execute on function public.finish_study_session_for_progress(text) to authenticated;

create or replace function public.get_my_progress_dashboard(p_timezone text default 'UTC')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_timezone text;
  v_today date;
  reward_row public.student_rewards%rowtype;
  anchor_day date;
  streak_days integer := 0;
  quizzes_completed integer := 0;
  total_focused_seconds bigint := 0;
  week_data jsonb;
  friend_data jsonb;
begin
  if v_user_id is null then
    raise exception 'Sign in to view your progress.' using errcode = '42501';
  end if;

  select name into v_timezone
  from pg_catalog.pg_timezone_names
  where name = p_timezone;
  v_timezone := coalesce(v_timezone, 'UTC');
  v_today := (now() at time zone v_timezone)::date;

  select * into reward_row
  from public.student_rewards
  where user_id = v_user_id;

  select coalesce(sum(focused_seconds), 0)
    into total_focused_seconds
  from public.student_progress_days
  where user_id = v_user_id;

  select max(activity_date)
    into anchor_day
  from public.student_progress_days
  where user_id = v_user_id
    and activity_date between v_today - 1 and v_today;

  while anchor_day is not null and exists (
    select 1 from public.student_progress_days
    where user_id = v_user_id
      and activity_date = anchor_day - streak_days
  ) loop
    streak_days := streak_days + 1;
  end loop;

  select count(*)::integer
    into quizzes_completed
  from public.study_space_quiz_attempts
  where user_id = v_user_id;

  select coalesce(jsonb_agg(day_item order by day_date), '[]'::jsonb)
    into week_data
  from (
    select dates.day_date,
      jsonb_build_object(
        'date', dates.day_date::date,
        'focused_seconds', coalesce(progress.focused_seconds, 0)
      ) as day_item
    from generate_series(
      v_today - 6,
      v_today,
      interval '1 day'
    ) as dates(day_date)
    left join public.student_progress_days as progress
      on progress.user_id = v_user_id
      and progress.activity_date = dates.day_date::date
  ) as week_rows;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'rank', ranked.friend_rank,
      'nickname', ranked.nickname,
      'avatar_id', ranked.avatar_id,
      'level', ranked.level,
      'xp', ranked.xp
    ) order by ranked.friend_rank
  ), '[]'::jsonb)
    into friend_data
  from (
    select
      row_number() over (
        order by rewards.xp desc, rewards.level desc, lower(profile.nickname), profile.id
      ) as friend_rank,
      profile.nickname,
      profile.avatar_id,
      rewards.level,
      rewards.xp
    from public.student_friendships as friendship
    join public.profiles as profile
      on profile.id = case
        when friendship.requester_id = v_user_id then friendship.addressee_id
        else friendship.requester_id
      end
    join public.student_rewards as rewards on rewards.user_id = profile.id
    where friendship.status = 'accepted'
      and v_user_id in (friendship.requester_id, friendship.addressee_id)
  ) as ranked;

  return jsonb_build_object(
    'xp', coalesce(reward_row.xp, 0),
    'level', coalesce(reward_row.level, floor(coalesce(reward_row.xp, 0) / 100.0)::integer + 1),
    'coins', coalesce(reward_row.coins, 0),
    'streak_days', streak_days,
    'total_focused_seconds', total_focused_seconds,
    'quizzes_completed', quizzes_completed,
    'week', week_data,
    'friends', friend_data
  );
end;
$$;

revoke all on function public.get_my_progress_dashboard(text) from public;
grant execute on function public.get_my_progress_dashboard(text) to authenticated;

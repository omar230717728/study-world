-- Public leaderboard data is limited to the nickname, avatar, level, and XP
-- needed by the Study World map. Friendship details are only for the caller.
create or replace function public.get_global_learner_leaderboard()
returns table(
  learner_rank bigint,
  student_id uuid,
  nickname text,
  avatar_id integer,
  xp integer,
  level integer,
  friendship_id uuid,
  friendship_status text
)
language sql
stable
security definer
set search_path = ''
as $$
  with ranked_learners as (
    select
      row_number() over (
        order by coalesce(reward.xp, 0) desc,
          coalesce(reward.level, 1) desc,
          profile.created_at asc,
          profile.id asc
      ) as learner_rank,
      profile.id as student_id,
      profile.nickname,
      profile.avatar_id,
      coalesce(reward.xp, 0)::integer as xp,
      coalesce(reward.level, 1)::integer as level
    from public.profiles as profile
    left join public.student_rewards as reward on reward.user_id = profile.id
  ),
  visible_learners as (
    select * from ranked_learners
    where learner_rank <= 10 or student_id = (select auth.uid())
  )
  select
    learner.learner_rank,
    learner.student_id,
    learner.nickname,
    learner.avatar_id,
    learner.xp,
    learner.level,
    friendship.id as friendship_id,
    case
      when learner.student_id = (select auth.uid()) then 'self'
      when friendship.status = 'accepted' then 'friends'
      when friendship.status = 'pending' and friendship.requester_id = (select auth.uid()) then 'pending_sent'
      when friendship.status = 'pending' and friendship.addressee_id = (select auth.uid()) then 'pending_received'
      else 'none'
    end as friendship_status
  from visible_learners as learner
  left join lateral (
    select request.id, request.status, request.requester_id, request.addressee_id
    from public.student_friendships as request
    where (request.requester_id = (select auth.uid()) and request.addressee_id = learner.student_id)
       or (request.addressee_id = (select auth.uid()) and request.requester_id = learner.student_id)
    limit 1
  ) as friendship on true
  where (select auth.uid()) is not null
  order by learner.learner_rank;
$$;

revoke all on function public.get_global_learner_leaderboard() from public;
revoke all on function public.get_global_learner_leaderboard() from anon;
grant execute on function public.get_global_learner_leaderboard() to authenticated;

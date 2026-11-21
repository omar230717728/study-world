-- Show who has submitted without exposing any estimate values before reveal.
create or replace function public.get_project_task_vote_status(p_project_id uuid)
returns table(
  task_id uuid,
  user_id uuid,
  nickname text,
  avatar_id integer,
  has_submitted boolean
)
language sql stable security definer set search_path = '' as $$
  select
    t.id,
    m.user_id,
    p.nickname,
    p.avatar_id,
    exists (
      select 1 from public.project_task_estimates e
      where e.task_id = t.id and e.user_id = m.user_id
    )
  from public.project_tasks t
  join public.project_room_members m on m.project_id = t.project_id
  join public.profiles p on p.id = m.user_id
  where t.project_id = p_project_id
    and public.is_project_room_member(p_project_id)
  order by t.created_at, m.joined_at;
$$;

revoke all on function public.get_project_task_vote_status(uuid) from public;
grant execute on function public.get_project_task_vote_status(uuid) to authenticated;

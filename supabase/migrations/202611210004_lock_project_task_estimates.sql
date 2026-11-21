-- Each member submits one private estimate; submitted votes cannot be edited.
create or replace function public.submit_project_task_estimate(p_task_id uuid, p_estimate text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_project_id uuid;
begin
  select t.project_id into v_project_id from public.project_tasks t
  where t.id = p_task_id and t.status = 'estimating';
  if v_project_id is null or not public.is_project_room_member(v_project_id) then
    raise exception 'This task is not accepting estimates.' using errcode = '42501';
  end if;
  if p_estimate is null or p_estimate not in ('30m', '1h', '2h', '4h', '8h', '16h+') then
    raise exception 'Choose one of the listed effort estimates.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.project_task_estimates e
    where e.task_id = p_task_id and e.user_id = auth.uid()
  ) then
    raise exception 'Your estimate has already been submitted and is locked.' using errcode = '23505';
  end if;
  insert into public.project_task_estimates(task_id, user_id, estimate)
  values (p_task_id, auth.uid(), p_estimate);
  update public.project_tasks set updated_at = now() where id = p_task_id;
end;
$$;

revoke all on function public.submit_project_task_estimate(uuid, text) from public;
grant execute on function public.submit_project_task_estimate(uuid, text) to authenticated;

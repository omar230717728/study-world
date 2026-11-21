-- Enforce the project workflow: estimate together, then assign and start work.
alter table public.project_tasks drop constraint if exists project_tasks_status_check;
update public.project_tasks set status = 'estimating' where status = 'todo';
alter table public.project_tasks alter column status set default 'estimating';
alter table public.project_tasks add constraint project_tasks_status_check
  check (status in ('estimating', 'assignment', 'in_progress', 'review', 'done'));
alter table public.project_tasks add column if not exists work_started_at timestamptz;
alter table public.project_tasks add column if not exists review_submitted_at timestamptz;
alter table public.project_tasks add column if not exists completed_at timestamptz;
alter table public.project_tasks add column if not exists updated_at timestamptz not null default now();

create or replace function public.create_project_task(p_project_id uuid, p_title text, p_definition text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_task uuid;
begin
  if not public.is_project_room_lead(p_project_id) then
    raise exception 'Only the Project Owner can create tasks.' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_title, ''))) not between 2 and 120 then
    raise exception 'Task title must be 2–120 characters.' using errcode = '22023';
  end if;
  insert into public.project_tasks(project_id, title, definition_of_done, created_by, status)
  values (p_project_id, trim(p_title), left(coalesce(p_definition, ''), 1000), auth.uid(), 'estimating')
  returning id into new_task;
  return new_task;
end;
$$;

create or replace function public.submit_project_task_estimate(p_task_id uuid, p_estimate text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_project_id uuid;
begin
  select t.project_id into v_project_id from public.project_tasks t
  where t.id = p_task_id and t.status = 'estimating';
  if v_project_id is null or not public.is_project_room_member(v_project_id) then
    raise exception 'This task is not accepting estimates.' using errcode = '42501';
  end if;
  if p_estimate not in ('30m', '1h', '2h', '4h', '8h', '16h+') then
    raise exception 'Choose one of the listed effort estimates.' using errcode = '22023';
  end if;
  insert into public.project_task_estimates(task_id, user_id, estimate)
  values (p_task_id, auth.uid(), p_estimate)
  on conflict (task_id, user_id) do update set estimate = excluded.estimate, submitted_at = now();
  update public.project_tasks set updated_at = now() where id = p_task_id;
end;
$$;

create or replace function public.reveal_project_task_estimates(p_task_id uuid, p_final_estimate text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_project_id uuid; member_count bigint; estimate_count bigint;
begin
  select t.project_id into v_project_id from public.project_tasks t
  where t.id = p_task_id and t.status = 'estimating';
  if v_project_id is null or not public.is_project_room_lead(v_project_id) then
    raise exception 'Only the Project Owner can close estimation.' using errcode = '42501';
  end if;
  select count(*) into member_count from public.project_room_members m where m.project_id = v_project_id;
  select count(*) into estimate_count from public.project_task_estimates e where e.task_id = p_task_id;
  if estimate_count < member_count then
    raise exception 'Wait for every project member to submit an estimate before opening assignment.' using errcode = '22023';
  end if;
  if p_final_estimate is not null and p_final_estimate not in ('30m', '1h', '2h', '4h', '8h', '16h+') then
    raise exception 'Choose a listed effort estimate.' using errcode = '22023';
  end if;
  update public.project_tasks
  set estimates_revealed = true, final_estimate = p_final_estimate, status = 'assignment', updated_at = now()
  where id = p_task_id;
end;
$$;

-- Replace the old unconstrained assignment function with an atomic assign-and-start action.
drop function if exists public.assign_project_task(uuid, uuid);

create or replace function public.assign_project_task(p_task_id uuid, p_user_id uuid, p_final_estimate text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_project_id uuid;
begin
  select t.project_id into v_project_id from public.project_tasks t
  where t.id = p_task_id and t.status = 'assignment' and t.estimates_revealed;
  if v_project_id is null or not public.is_project_room_lead(v_project_id) then
    raise exception 'This task is not ready for assignment, or you are not the Project Owner.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.project_room_members m where m.project_id = v_project_id and m.user_id = p_user_id) then
    raise exception 'Choose a current project member as the owner.' using errcode = '22023';
  end if;
  if p_final_estimate is null or p_final_estimate not in ('30m', '1h', '2h', '4h', '8h', '16h+') then
    raise exception 'Choose a listed final effort estimate.' using errcode = '22023';
  end if;
  update public.project_tasks
  set assignee_id = p_user_id, final_estimate = p_final_estimate, status = 'in_progress',
      work_started_at = now(), updated_at = now()
  where id = p_task_id;
end;
$$;

create or replace function public.adjust_project_task_estimate(p_task_id uuid, p_final_estimate text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_project_id uuid; v_status text;
begin
  select t.project_id, t.status into v_project_id, v_status
  from public.project_tasks t where t.id = p_task_id and t.estimates_revealed;
  if v_project_id is null or not public.is_project_room_lead(v_project_id) then
    raise exception 'Only the Project Owner can adjust the agreed effort.' using errcode = '42501';
  end if;
  if v_status = 'done' then raise exception 'Completed tasks are locked.' using errcode = '22023'; end if;
  if p_final_estimate is null or p_final_estimate not in ('30m', '1h', '2h', '4h', '8h', '16h+') then
    raise exception 'Choose a listed effort estimate.' using errcode = '22023';
  end if;
  update public.project_tasks set final_estimate = p_final_estimate, updated_at = now() where id = p_task_id;
end;
$$;

create or replace function public.update_project_task_status(p_task_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_project_id uuid; v_assignee uuid; v_current_status text;
begin
  select t.project_id, t.assignee_id, t.status into v_project_id, v_assignee, v_current_status
  from public.project_tasks t where t.id = p_task_id;
  if v_project_id is null or not public.is_project_room_member(v_project_id) then
    raise exception 'Join this project to update its work.' using errcode = '42501';
  end if;
  if p_status = 'review' and v_current_status = 'in_progress' and v_assignee = auth.uid() then
    update public.project_tasks set status = 'review', review_submitted_at = now(), updated_at = now() where id = p_task_id;
    return;
  end if;
  if public.is_project_room_lead(v_project_id) and v_current_status = 'review' and p_status in ('in_progress', 'done') then
    update public.project_tasks
    set status = p_status,
        completed_at = case when p_status = 'done' then now() else null end,
        updated_at = now()
    where id = p_task_id;
    return;
  end if;
  raise exception 'Only the assignee can submit work for review; the Project Owner approves or returns it.' using errcode = '42501';
end;
$$;

revoke all on function public.create_project_task(uuid, text, text) from public;
revoke all on function public.submit_project_task_estimate(uuid, text) from public;
revoke all on function public.reveal_project_task_estimates(uuid, text) from public;
revoke all on function public.assign_project_task(uuid, uuid, text) from public;
revoke all on function public.adjust_project_task_estimate(uuid, text) from public;
revoke all on function public.update_project_task_status(uuid, text) from public;
grant execute on function public.create_project_task(uuid, text, text) to authenticated;
grant execute on function public.submit_project_task_estimate(uuid, text) to authenticated;
grant execute on function public.reveal_project_task_estimates(uuid, text) to authenticated;
grant execute on function public.assign_project_task(uuid, uuid, text) to authenticated;
grant execute on function public.adjust_project_task_estimate(uuid, text) to authenticated;
grant execute on function public.update_project_task_status(uuid, text) to authenticated;

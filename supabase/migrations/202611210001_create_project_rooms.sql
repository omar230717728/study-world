-- Small, collaborative project boards for class assignments.
create table if not exists public.project_rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  brief text not null default '' check (char_length(brief) <= 2000),
  due_date date,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.project_room_members (
  project_id uuid not null references public.project_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('lead', 'member')),
  joined_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create table if not exists public.project_room_invites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.project_rooms(id) on delete cascade,
  invited_user_id uuid not null references auth.users(id) on delete cascade,
  invited_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  unique (project_id, invited_user_id)
);

create table if not exists public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.project_rooms(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 120),
  definition_of_done text not null default '' check (char_length(definition_of_done) <= 1000),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'review', 'done')),
  assignee_id uuid references auth.users(id) on delete set null,
  final_estimate text check (final_estimate in ('30m', '1h', '2h', '4h', '8h', '16h+')),
  estimates_revealed boolean not null default false,
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.project_task_estimates (
  task_id uuid not null references public.project_tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  estimate text not null check (estimate in ('30m', '1h', '2h', '4h', '8h', '16h+')),
  submitted_at timestamptz not null default now(),
  primary key (task_id, user_id)
);

create index if not exists project_room_members_user_idx on public.project_room_members(user_id, project_id);
create index if not exists project_tasks_project_status_idx on public.project_tasks(project_id, status, created_at);

alter table public.project_room_members replica identity full;
alter table public.project_tasks replica identity full;
alter table public.project_task_estimates replica identity full;
do $$
begin
  begin alter publication supabase_realtime add table public.project_room_members; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.project_tasks; exception when duplicate_object then null; end;
end;
$$;

alter table public.project_rooms enable row level security;
alter table public.project_room_members enable row level security;
alter table public.project_room_invites enable row level security;
alter table public.project_tasks enable row level security;
alter table public.project_task_estimates enable row level security;

grant select on public.project_rooms, public.project_room_members, public.project_room_invites,
  public.project_tasks, public.project_task_estimates to authenticated;

create or replace function public.is_project_room_member(p_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.project_room_members m
    where m.project_id = p_project_id and m.user_id = (select auth.uid()));
$$;

create or replace function public.is_project_room_lead(p_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.project_room_members m
    where m.project_id = p_project_id and m.user_id = (select auth.uid()) and m.role = 'lead');
$$;

create or replace function public.get_project_room_members(p_project_id uuid)
returns table(user_id uuid, role text, nickname text, avatar_id integer)
language sql stable security definer set search_path = '' as $$
  select m.user_id, m.role, p.nickname, p.avatar_id
  from public.project_room_members m
  join public.profiles p on p.id=m.user_id
  where m.project_id=p_project_id and public.is_project_room_member(p_project_id)
  order by m.joined_at;
$$;

revoke all on function public.is_project_room_member(uuid) from public;
revoke all on function public.is_project_room_lead(uuid) from public;
revoke all on function public.get_project_room_members(uuid) from public;
grant execute on function public.is_project_room_member(uuid) to authenticated;
grant execute on function public.is_project_room_lead(uuid) to authenticated;
grant execute on function public.get_project_room_members(uuid) to authenticated;

create policy "Project members can view their projects" on public.project_rooms for select to authenticated
  using (public.is_project_room_member(id));
create policy "Project members can view membership" on public.project_room_members for select to authenticated
  using (public.is_project_room_member(project_id));
create policy "Invite participants can view project invites" on public.project_room_invites for select to authenticated
  using (invited_user_id = (select auth.uid()) or invited_by = (select auth.uid()) or public.is_project_room_member(project_id));
create policy "Project members can view tasks" on public.project_tasks for select to authenticated
  using (public.is_project_room_member(project_id));
create policy "Members see own or revealed estimates" on public.project_task_estimates for select to authenticated
  using (user_id = (select auth.uid()) or exists (
    select 1 from public.project_tasks t where t.id = task_id and t.estimates_revealed
      and public.is_project_room_member(t.project_id)));

create or replace function public.create_project_room(p_name text, p_brief text, p_due_date date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to create a project.' using errcode = '42501'; end if;
  if char_length(trim(coalesce(p_name,''))) not between 2 and 80 then raise exception 'Project name must be 2–80 characters.' using errcode = '22023'; end if;
  insert into public.project_rooms(name, brief, due_date, created_by)
    values (trim(p_name), left(coalesce(p_brief,''),2000), p_due_date, auth.uid()) returning id into new_id;
  insert into public.project_room_members(project_id,user_id,role) values(new_id,auth.uid(),'lead');
  return new_id;
end; $$;

create or replace function public.invite_project_room_member(p_project_id uuid, p_user_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_invite uuid; project_name text; old_status text;
begin
  if not public.is_project_room_lead(p_project_id) then raise exception 'Only the Project Lead can invite members.' using errcode = '42501'; end if;
  if p_user_id is null or p_user_id = auth.uid() then raise exception 'Choose a friend to invite.' using errcode = '22023'; end if;
  if not exists (select 1 from public.get_my_friendships() f where f.other_user_id=p_user_id and f.status='accepted') then
    raise exception 'You can invite accepted Study World friends only.' using errcode = '42501'; end if;
  if exists(select 1 from public.project_room_members where project_id=p_project_id and user_id=p_user_id) then raise exception 'This friend is already in the project.' using errcode='23505'; end if;
  select name into project_name from public.project_rooms where id=p_project_id;
  select id,status into new_invite,old_status from public.project_room_invites where project_id=p_project_id and invited_user_id=p_user_id for update;
  if new_invite is not null and old_status='pending' then
    if not exists (
      select 1 from public.student_notifications n
      where n.user_id=p_user_id and n.type='project_invite' and not n.is_read
        and position('[project-room-invite:' || new_invite::text || ']' in n.message) > 0
    ) then
      insert into public.student_notifications(user_id,type,message)
        values(p_user_id,'project_invite',format('You were invited to %s. [project-room-invite:%s]',project_name,new_invite));
    end if;
    return new_invite;
  end if;
  if new_invite is null then
    insert into public.project_room_invites(project_id,invited_user_id,invited_by) values(p_project_id,p_user_id,auth.uid()) returning id into new_invite;
  else
    update public.project_room_invites set status='pending', invited_by=auth.uid(), created_at=now() where id=new_invite;
  end if;
  insert into public.student_notifications(user_id,type,message)
    values(p_user_id,'project_invite',format('You were invited to %s. [project-room-invite:%s]',project_name,new_invite));
  return new_invite;
end; $$;

create or replace function public.respond_to_project_room_invite(p_invite_id uuid, p_accept boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare invite public.project_room_invites%rowtype;
begin
  select * into invite from public.project_room_invites where id=p_invite_id and invited_user_id=auth.uid() for update;
  if not found or invite.status <> 'pending' then raise exception 'This project invitation is no longer available.' using errcode='22023'; end if;
  update public.project_room_invites set status=case when p_accept then 'accepted' else 'declined' end where id=p_invite_id;
  if p_accept then insert into public.project_room_members(project_id,user_id,role) values(invite.project_id,auth.uid(),'member') on conflict do nothing; end if;
  return invite.project_id;
end; $$;

create or replace function public.create_project_task(p_project_id uuid,p_title text,p_definition text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_task uuid;
begin
  if not public.is_project_room_member(p_project_id) then raise exception 'Join this project to add tasks.' using errcode='42501'; end if;
  if char_length(trim(coalesce(p_title,''))) not between 2 and 120 then raise exception 'Task title must be 2–120 characters.' using errcode='22023'; end if;
  insert into public.project_tasks(project_id,title,definition_of_done,created_by)
    values(p_project_id,trim(p_title),left(coalesce(p_definition,''),1000),auth.uid()) returning id into new_task;
  return new_task;
end; $$;

create or replace function public.submit_project_task_estimate(p_task_id uuid,p_estimate text)
returns void language plpgsql security definer set search_path = '' as $$
declare project_id uuid;
begin
  select t.project_id into project_id from public.project_tasks t where t.id=p_task_id and not t.estimates_revealed;
  if project_id is null or not public.is_project_room_member(project_id) then raise exception 'This task is not open for estimating.' using errcode='42501'; end if;
  if p_estimate not in ('30m','1h','2h','4h','8h','16h+') then raise exception 'Choose one of the listed estimate sizes.' using errcode='22023'; end if;
  insert into public.project_task_estimates(task_id,user_id,estimate) values(p_task_id,auth.uid(),p_estimate)
    on conflict(task_id,user_id) do update set estimate=excluded.estimate,submitted_at=now();
  update public.project_tasks set updated_at=now() where id=p_task_id;
end; $$;

create or replace function public.get_project_task_estimate_counts(p_project_id uuid)
returns table(task_id uuid, submission_count bigint)
language sql stable security definer set search_path = '' as $$
  select e.task_id, count(*)
  from public.project_task_estimates e
  join public.project_tasks t on t.id=e.task_id
  where t.project_id=p_project_id and public.is_project_room_member(p_project_id)
  group by e.task_id;
$$;

create or replace function public.reveal_project_task_estimates(p_task_id uuid,p_final_estimate text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_project_id uuid;
begin
  select t.project_id into v_project_id from public.project_tasks t where t.id=p_task_id;
  if not public.is_project_room_lead(v_project_id) then raise exception 'Only the Project Lead can finalize an estimate.' using errcode='42501'; end if;
  if p_final_estimate not in ('30m','1h','2h','4h','8h','16h+') then raise exception 'Choose a listed final estimate.' using errcode='22023'; end if;
  update public.project_tasks set estimates_revealed=true,final_estimate=p_final_estimate where id=p_task_id;
end; $$;

create or replace function public.assign_project_task(p_task_id uuid,p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_project_id uuid;
begin
  select t.project_id into v_project_id from public.project_tasks t where t.id=p_task_id;
  if not public.is_project_room_lead(v_project_id) then raise exception 'Only the Project Lead can assign tasks.' using errcode='42501'; end if;
  if p_user_id is not null and not exists(select 1 from public.project_room_members m where m.project_id=v_project_id and m.user_id=p_user_id) then raise exception 'Choose a project member.' using errcode='22023'; end if;
  update public.project_tasks set assignee_id=p_user_id where id=p_task_id;
end; $$;

create or replace function public.update_project_task_status(p_task_id uuid,p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_project_id uuid; v_assignee uuid;
begin
  select t.project_id,t.assignee_id into v_project_id,v_assignee from public.project_tasks t where t.id=p_task_id;
  if not public.is_project_room_member(v_project_id) or (v_assignee is not null and v_assignee <> auth.uid()) then raise exception 'Only the assigned member can update this task.' using errcode='42501'; end if;
  if p_status not in ('todo','in_progress','review','done') then raise exception 'Choose a valid task status.' using errcode='22023'; end if;
  update public.project_tasks set status=p_status where id=p_task_id;
end; $$;

revoke all on function public.create_project_room(text,text,date) from public;
revoke all on function public.invite_project_room_member(uuid,uuid) from public;
revoke all on function public.respond_to_project_room_invite(uuid,boolean) from public;
revoke all on function public.create_project_task(uuid,text,text) from public;
revoke all on function public.submit_project_task_estimate(uuid,text) from public;
revoke all on function public.get_project_task_estimate_counts(uuid) from public;
revoke all on function public.reveal_project_task_estimates(uuid,text) from public;
revoke all on function public.assign_project_task(uuid,uuid) from public;
revoke all on function public.update_project_task_status(uuid,text) from public;
grant execute on function public.create_project_room(text,text,date) to authenticated;
grant execute on function public.invite_project_room_member(uuid,uuid) to authenticated;
grant execute on function public.respond_to_project_room_invite(uuid,boolean) to authenticated;
grant execute on function public.create_project_task(uuid,text,text) to authenticated;
grant execute on function public.submit_project_task_estimate(uuid,text) to authenticated;
grant execute on function public.get_project_task_estimate_counts(uuid) to authenticated;
grant execute on function public.reveal_project_task_estimates(uuid,text) to authenticated;
grant execute on function public.assign_project_task(uuid,uuid) to authenticated;
grant execute on function public.update_project_task_status(uuid,text) to authenticated;

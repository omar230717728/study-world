-- Re-notify a friend when their project invite is still pending but its
-- earlier notification has already been read.
create or replace function public.invite_project_room_member(p_project_id uuid, p_user_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_invite uuid; project_name text; old_status text;
begin
  if not public.is_project_room_lead(p_project_id) then
    raise exception 'Only the Project Lead can invite members.' using errcode = '42501';
  end if;
  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'Choose a friend to invite.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.get_my_friendships() f
    where f.other_user_id = p_user_id and f.status = 'accepted'
  ) then
    raise exception 'You can invite accepted Study World friends only.' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.project_room_members m
    where m.project_id = p_project_id and m.user_id = p_user_id
  ) then
    raise exception 'This friend is already in the project.' using errcode = '23505';
  end if;

  select r.name into project_name from public.project_rooms r where r.id = p_project_id;
  if project_name is null then
    raise exception 'This project could not be found.' using errcode = '22023';
  end if;

  select i.id, i.status into new_invite, old_status
  from public.project_room_invites i
  where i.project_id = p_project_id and i.invited_user_id = p_user_id
  for update;

  if new_invite is not null and old_status = 'pending' then
    if not exists (
      select 1 from public.student_notifications n
      where n.user_id = p_user_id and n.type = 'project_invite' and not n.is_read
        and position('[project-room-invite:' || new_invite::text || ']' in n.message) > 0
    ) then
      insert into public.student_notifications(user_id, type, message)
      values (p_user_id, 'project_invite', format('You were invited to %s. [project-room-invite:%s]', project_name, new_invite));
    end if;
    return new_invite;
  end if;

  if new_invite is null then
    insert into public.project_room_invites(project_id, invited_user_id, invited_by)
    values (p_project_id, p_user_id, auth.uid()) returning id into new_invite;
  else
    update public.project_room_invites
    set status = 'pending', invited_by = auth.uid(), created_at = now()
    where id = new_invite;
  end if;

  insert into public.student_notifications(user_id, type, message)
  values (p_user_id, 'project_invite', format('You were invited to %s. [project-room-invite:%s]', project_name, new_invite));
  return new_invite;
end;
$$;

revoke all on function public.invite_project_room_member(uuid, uuid) from public;
grant execute on function public.invite_project_room_member(uuid, uuid) to authenticated;

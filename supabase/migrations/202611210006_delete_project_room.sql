-- Allow only a project owner to permanently remove a project room and its contents.
create or replace function public.delete_project_room(p_project_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  invite_row record;
begin
  if not public.is_project_room_lead(p_project_id) then
    raise exception 'Only the Project Owner can delete this project.' using errcode = '42501';
  end if;

  -- Remove invitation notifications that point to this project's invites.
  for invite_row in
    select id, invited_user_id from public.project_room_invites where project_id = p_project_id
  loop
    delete from public.student_notifications
    where user_id = invite_row.invited_user_id
      and type = 'project_invite'
      and position('[project-room-invite:' || invite_row.id::text || ']' in message) > 0;
  end loop;

  delete from public.project_rooms where id = p_project_id;
  if not found then
    raise exception 'Project not found.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.delete_project_room(uuid) from public;
grant execute on function public.delete_project_room(uuid) to authenticated;

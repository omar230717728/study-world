-- Let an invited room member decline their invitation from the notification panel.
create or replace function public.decline_study_space_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  invite_row public.study_space_invites%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in to respond to this room invitation.' using errcode = '42501';
  end if;

  select * into invite_row
  from public.study_space_invites
  where id = p_invite_id and invited_user_id = auth.uid()
  for update;

  if not found then
    raise exception 'This room invitation is unavailable.' using errcode = '42501';
  end if;

  if invite_row.status = 'declined' then
    return;
  end if;
  if invite_row.status <> 'pending' then
    raise exception 'This room invitation is no longer pending.' using errcode = '22023';
  end if;

  update public.study_space_invites
  set status = 'declined'
  where id = p_invite_id;
end;
$$;

revoke all on function public.decline_study_space_invite(uuid) from public;
grant execute on function public.decline_study_space_invite(uuid) to authenticated;

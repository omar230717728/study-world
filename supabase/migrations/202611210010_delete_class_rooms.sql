-- Keep a retryable storage cleanup job after the room and its membership disappear.
create table if not exists public.study_space_cleanup_jobs (
  space_id bigint primary key,
  created_at timestamptz not null default now()
);
alter table public.study_space_cleanup_jobs enable row level security;
revoke all on public.study_space_cleanup_jobs from anon, authenticated;
grant select, insert, delete on public.study_space_cleanup_jobs to service_role;

create or replace function public.delete_owned_study_space(p_space_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_owner uuid;
begin
  select owner_id into v_owner from public.study_spaces where id = p_space_id for update;
  if auth.uid() is null or v_owner is distinct from auth.uid() then
    raise exception 'Only the room owner can delete this room.' using errcode = '42501';
  end if;
  insert into public.study_space_cleanup_jobs(space_id) values(p_space_id) on conflict do nothing;
  delete from public.study_spaces where id = p_space_id;
end;
$$;
revoke all on function public.delete_owned_study_space(bigint) from public;
grant execute on function public.delete_owned_study_space(bigint) to authenticated;
notify pgrst, 'reload schema';

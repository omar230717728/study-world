-- Keep one immutable shared summary per source resource.
-- If a resource is removed, retain its summary and the original filename.
create table if not exists public.study_space_summaries (
  id uuid primary key default gen_random_uuid(),
  space_id bigint not null references public.study_spaces(id) on delete cascade,
  resource_id uuid references public.study_space_resources(id) on delete set null,
  source_name text not null check (char_length(source_name) between 1 and 255),
  content text not null check (char_length(trim(content)) between 1 and 50000),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists study_space_summaries_space_created_idx
  on public.study_space_summaries(space_id, created_at desc);

create unique index if not exists study_space_summaries_one_per_resource_idx
  on public.study_space_summaries(resource_id)
  where resource_id is not null;

alter table public.study_space_summaries enable row level security;
grant select, insert on public.study_space_summaries to authenticated;

create policy "Room members can view shared summaries"
  on public.study_space_summaries for select to authenticated
  using (public.is_study_space_member(space_id));

create policy "Room members can create shared summaries"
  on public.study_space_summaries for insert to authenticated
  with check (
    public.is_study_space_member(space_id)
    and created_by = (select auth.uid())
  );

do $$
begin
  alter publication supabase_realtime add table public.study_space_summaries;
exception
  when duplicate_object then null;
end;
$$;

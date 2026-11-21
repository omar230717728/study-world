-- Shared PDFs live once in private Storage; the database keeps only library metadata.
create table if not exists public.study_space_resources (
  id uuid primary key default gen_random_uuid(),
  space_id bigint not null references public.study_spaces(id) on delete cascade,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  original_filename text not null check (char_length(original_filename) between 1 and 255),
  storage_path text not null unique,
  file_size_bytes bigint not null check (file_size_bytes between 1 and 20971520),
  created_at timestamptz not null default now(),
  check (storage_path like space_id::text || '/%')
);

create index if not exists study_space_resources_space_created_idx
  on public.study_space_resources(space_id, created_at desc);

alter table public.study_space_resources replica identity full;
alter table public.study_space_resources enable row level security;
grant select, insert, delete on public.study_space_resources to authenticated;

create policy "Room members can view shared resources"
  on public.study_space_resources for select to authenticated
  using (public.is_study_space_member(space_id));

create policy "Room members can upload shared resources"
  on public.study_space_resources for insert to authenticated
  with check (
    public.is_study_space_member(space_id)
    and uploaded_by = (select auth.uid())
  );

create policy "Room members can remove shared resources"
  on public.study_space_resources for delete to authenticated
  using (public.is_study_space_member(space_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'study-space-resources',
  'study-space-resources',
  false,
  20971520,
  array['application/pdf']::text[]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Room members can view resource files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'study-space-resources'
    and case
      when (storage.foldername(name))[1] ~ '^[0-9]+$'
        then public.is_study_space_member((storage.foldername(name))[1]::bigint)
      else false
    end
  );

create policy "Room members can upload resource files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'study-space-resources'
    and case
      when (storage.foldername(name))[1] ~ '^[0-9]+$'
        then public.is_study_space_member((storage.foldername(name))[1]::bigint)
      else false
    end
  );

create policy "Room members can delete resource files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'study-space-resources'
    and case
      when (storage.foldername(name))[1] ~ '^[0-9]+$'
        then public.is_study_space_member((storage.foldername(name))[1]::bigint)
      else false
    end
  );

do $$
begin
  alter publication supabase_realtime add table public.study_space_resources;
exception
  when duplicate_object then null;
end;
$$;

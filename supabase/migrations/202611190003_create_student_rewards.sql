-- A new profile starts with an empty progress record so the home page can load.
create table if not exists public.student_rewards (
  user_id uuid primary key references auth.users(id) on delete cascade,
  coins integer not null default 0 check (coins >= 0),
  xp integer not null default 0 check (xp >= 0),
  level integer not null default 1 check (level >= 1),
  created_at timestamptz not null default now()
);

alter table public.student_rewards enable row level security;
grant select on public.student_rewards to authenticated;

create policy "Users can read their own rewards"
  on public.student_rewards for select to authenticated
  using (user_id = (select auth.uid()));

create function public.initialize_student_rewards()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.student_rewards(user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

revoke all on function public.initialize_student_rewards() from public;

create trigger initialize_student_rewards_after_profile_insert
  after insert on public.profiles
  for each row execute function public.initialize_student_rewards();

insert into public.student_rewards(user_id)
select id from public.profiles
on conflict (user_id) do nothing;

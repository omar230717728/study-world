-- Shared room quizzes are immutable; each learner keeps only their latest attempt.
create table if not exists public.study_space_quizzes (
  id uuid primary key default gen_random_uuid(),
  space_id bigint not null references public.study_spaces(id) on delete cascade,
  resource_id uuid references public.study_space_resources(id) on delete set null,
  source_name text not null check (char_length(source_name) between 1 and 255),
  title text not null check (char_length(trim(title)) between 1 and 120),
  questions jsonb not null
    check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) = 5),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists study_space_quizzes_space_created_idx
  on public.study_space_quizzes(space_id, created_at desc);
create index if not exists study_space_quizzes_resource_idx
  on public.study_space_quizzes(resource_id, created_at desc);

alter table public.study_space_quizzes replica identity full;
alter table public.study_space_quizzes enable row level security;
grant select, insert on public.study_space_quizzes to authenticated;

drop policy if exists "Room members can view shared quizzes"
  on public.study_space_quizzes;
create policy "Room members can view shared quizzes"
  on public.study_space_quizzes for select to authenticated
  using (public.is_study_space_member(space_id));

drop policy if exists "Room members can create shared quizzes"
  on public.study_space_quizzes;
create policy "Room members can create shared quizzes"
  on public.study_space_quizzes for insert to authenticated
  with check (
    public.is_study_space_member(space_id)
    and created_by = (select auth.uid())
  );

create table if not exists public.study_space_quiz_attempts (
  quiz_id uuid not null references public.study_space_quizzes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  answers jsonb not null check (jsonb_typeof(answers) = 'array'),
  score integer not null check (score between 0 and 5),
  question_count integer not null default 5 check (question_count = 5),
  completed_at timestamptz not null default now(),
  primary key (quiz_id, user_id)
);

alter table public.study_space_quiz_attempts replica identity full;
alter table public.study_space_quiz_attempts enable row level security;
grant select on public.study_space_quiz_attempts to authenticated;

drop policy if exists "Students can view their own room quiz attempts"
  on public.study_space_quiz_attempts;
create policy "Students can view their own room quiz attempts"
  on public.study_space_quiz_attempts for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.study_space_quizzes as quiz
      where quiz.id = quiz_id and public.is_study_space_member(quiz.space_id)
    )
  );

create or replace function public.submit_study_space_quiz_attempt(
  p_quiz_id uuid,
  p_answers jsonb
)
returns table(score integer, question_count integer, correct_indices jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  quiz_row public.study_space_quizzes%rowtype;
  total integer;
  answer_index integer;
  correct_index integer;
  earned integer := 0;
  answer_text text;
  indices jsonb;
  question_index integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in to submit this quiz.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_answers) <> 'array' then
    raise exception 'Quiz answers must be submitted as a list.' using errcode = '22023';
  end if;

  select * into quiz_row
  from public.study_space_quizzes
  where id = p_quiz_id
  for share;
  if not found or not public.is_study_space_member(quiz_row.space_id) then
    raise exception 'This quiz is unavailable in your room.' using errcode = '42501';
  end if;

  total := jsonb_array_length(quiz_row.questions);
  if total <> 5 or jsonb_array_length(p_answers) <> total then
    raise exception 'The quiz answers do not match this quiz.' using errcode = '22023';
  end if;

  for question_index in 0..total - 1 loop
    answer_text := p_answers ->> question_index;
    if answer_text is null or answer_text !~ '^[0-3]$' then
      raise exception 'Choose an answer for each question before submitting.' using errcode = '22023';
    end if;
    answer_index := answer_text::integer;
    correct_index := (quiz_row.questions -> question_index ->> 'correct_index')::integer;
    if correct_index < 0 or correct_index > 3 then
      raise exception 'This quiz has an invalid answer key.' using errcode = '22023';
    end if;
    if answer_index = correct_index then
      earned := earned + 1;
    end if;
  end loop;

  select jsonb_agg(item.value -> 'correct_index' order by item.ordinality)
    into indices
  from jsonb_array_elements(quiz_row.questions) with ordinality as item(value, ordinality);

  insert into public.study_space_quiz_attempts(quiz_id, user_id, answers, score, question_count, completed_at)
  values (p_quiz_id, auth.uid(), p_answers, earned, total, now())
  on conflict (quiz_id, user_id) do update
    set answers = excluded.answers,
        score = excluded.score,
        question_count = excluded.question_count,
        completed_at = excluded.completed_at;

  return query select earned, total, indices;
end;
$$;

revoke all on function public.submit_study_space_quiz_attempt(uuid, jsonb) from public;
grant execute on function public.submit_study_space_quiz_attempt(uuid, jsonb) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.study_space_quizzes;
exception
  when duplicate_object then null;
end;
$$;

do $$
begin
  alter publication supabase_realtime add table public.study_space_quiz_attempts;
exception
  when duplicate_object then null;
end;
$$;

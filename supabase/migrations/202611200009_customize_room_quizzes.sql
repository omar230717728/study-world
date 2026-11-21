-- Add NotebookLM-style difficulty and question-count choices to shared room quizzes.
-- Existing quizzes are treated as medium difficulty and keep their five questions.

alter table public.study_space_quizzes
  add column if not exists difficulty text not null default 'medium';

alter table public.study_space_quizzes
  drop constraint if exists study_space_quizzes_difficulty_check;
alter table public.study_space_quizzes
  add constraint study_space_quizzes_difficulty_check
  check (difficulty in ('easy', 'medium', 'hard'));

alter table public.study_space_quizzes
  drop constraint if exists study_space_quizzes_questions_check;
alter table public.study_space_quizzes
  add constraint study_space_quizzes_questions_check
  check (
    jsonb_typeof(questions) = 'array'
    and jsonb_array_length(questions) in (5, 10, 15)
  );

alter table public.study_space_quiz_attempts
  drop constraint if exists study_space_quiz_attempts_score_check;
alter table public.study_space_quiz_attempts
  add constraint study_space_quiz_attempts_score_check
  check (score between 0 and 15);

alter table public.study_space_quiz_attempts
  drop constraint if exists study_space_quiz_attempts_question_count_check;
alter table public.study_space_quiz_attempts
  add constraint study_space_quiz_attempts_question_count_check
  check (question_count in (5, 10, 15));

alter table public.study_space_quiz_attempts
  drop constraint if exists study_space_quiz_attempts_answers_check;
alter table public.study_space_quiz_attempts
  add constraint study_space_quiz_attempts_answers_check
  check (
    jsonb_typeof(answers) = 'array'
    and jsonb_array_length(answers) = question_count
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
  if total not in (5, 10, 15) or jsonb_array_length(p_answers) <> total then
    raise exception 'The quiz answers do not match this quiz.' using errcode = '22023';
  end if;

  for question_index in 0..(total - 1) loop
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

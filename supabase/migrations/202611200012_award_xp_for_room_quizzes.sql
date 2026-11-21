-- Award XP for correct answers on a learner's best score for each room quiz.
-- Retakes can earn only the points from a better score, preventing XP farming.

alter table public.study_space_quiz_attempts
  add column if not exists best_score integer;
alter table public.study_space_quiz_attempts
  add column if not exists xp_awarded integer not null default 0;

update public.study_space_quiz_attempts
set best_score = score
where best_score is null;

alter table public.study_space_quiz_attempts
  alter column best_score set not null;

alter table public.study_space_quiz_attempts
  drop constraint if exists study_space_quiz_attempts_best_score_check;
alter table public.study_space_quiz_attempts
  add constraint study_space_quiz_attempts_best_score_check
  check (best_score between 0 and question_count);

alter table public.study_space_quiz_attempts
  drop constraint if exists study_space_quiz_attempts_xp_awarded_check;
alter table public.study_space_quiz_attempts
  add constraint study_space_quiz_attempts_xp_awarded_check
  check (xp_awarded >= 0 and xp_awarded <= best_score * 5);

-- Credit already-saved quiz scores once. The xp_awarded guard makes rerunning
-- this migration harmless and avoids duplicating those historical rewards.
with credits as (
  update public.study_space_quiz_attempts
  set xp_awarded = best_score * 5
  where xp_awarded = 0 and best_score > 0
  returning user_id, xp_awarded
), totals as (
  select user_id, sum(xp_awarded)::integer as xp_to_add
  from credits
  group by user_id
)
update public.student_rewards as rewards
set xp = rewards.xp + totals.xp_to_add,
    level = greatest(
      rewards.level,
      floor((rewards.xp + totals.xp_to_add) / 100.0)::integer + 1
    )
from totals
where rewards.user_id = totals.user_id;

drop function if exists public.submit_study_space_quiz_attempt(uuid, jsonb);

create function public.submit_study_space_quiz_attempt(
  p_quiz_id uuid,
  p_answers jsonb
)
returns table(
  score integer,
  question_count integer,
  correct_indices jsonb,
  earned_xp integer,
  total_xp integer,
  current_level integer,
  level_up boolean,
  best_score integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  quiz_row public.study_space_quizzes%rowtype;
  v_total integer;
  v_answer_index integer;
  v_correct_index integer;
  v_score integer := 0;
  v_answer_text text;
  v_correct_indices jsonb;
  v_question_index integer;
  v_previous_best integer := 0;
  v_previous_xp_awarded integer := 0;
  v_best_score integer;
  v_xp_award integer := 0;
  v_previous_level integer := 1;
  v_total_xp integer := 0;
  v_current_level integer := 1;
begin
  if auth.uid() is null then
    raise exception 'Sign in to submit this quiz.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_answers) <> 'array' then
    raise exception 'Quiz answers must be submitted as a list.' using errcode = '22023';
  end if;

  -- Serialize first submissions for this quiz so simultaneous attempts cannot
  -- award the same best-score improvement twice.
  select * into quiz_row
  from public.study_space_quizzes
  where id = p_quiz_id
  for update;
  if not found or not public.is_study_space_member(quiz_row.space_id) then
    raise exception 'This quiz is unavailable in your room.' using errcode = '42501';
  end if;

  v_total := jsonb_array_length(quiz_row.questions);
  if v_total not in (5, 10, 15) or jsonb_array_length(p_answers) <> v_total then
    raise exception 'The quiz answers do not match this quiz.' using errcode = '22023';
  end if;

  for v_question_index in 0..(v_total - 1) loop
    v_answer_text := p_answers ->> v_question_index;
    if v_answer_text is null or v_answer_text !~ '^[0-3]$' then
      raise exception 'Choose an answer for each question before submitting.' using errcode = '22023';
    end if;
    v_answer_index := v_answer_text::integer;
    v_correct_index := (quiz_row.questions -> v_question_index ->> 'correct_index')::integer;
    if v_correct_index < 0 or v_correct_index > 3 then
      raise exception 'This quiz has an invalid answer key.' using errcode = '22023';
    end if;
    if v_answer_index = v_correct_index then
      v_score := v_score + 1;
    end if;
  end loop;

  select jsonb_agg(item.value -> 'correct_index' order by item.ordinality)
    into v_correct_indices
  from jsonb_array_elements(quiz_row.questions) with ordinality as item(value, ordinality);

  select attempt.best_score, attempt.xp_awarded
    into v_previous_best, v_previous_xp_awarded
  from public.study_space_quiz_attempts as attempt
  where attempt.quiz_id = p_quiz_id and attempt.user_id = auth.uid()
  for update;

  if not found then
    v_previous_best := 0;
    v_previous_xp_awarded := 0;
  end if;

  v_best_score := greatest(v_previous_best, v_score);
  v_xp_award := greatest(v_best_score - v_previous_best, 0) * 5;

  insert into public.study_space_quiz_attempts(
    quiz_id, user_id, answers, score, question_count, completed_at, best_score, xp_awarded
  ) values (
    p_quiz_id, auth.uid(), p_answers, v_score, v_total, now(), v_best_score, v_xp_award
  )
  on conflict (quiz_id, user_id) do update
    set answers = excluded.answers,
        score = excluded.score,
        question_count = excluded.question_count,
        completed_at = excluded.completed_at,
        best_score = greatest(public.study_space_quiz_attempts.best_score, excluded.best_score),
        xp_awarded = public.study_space_quiz_attempts.xp_awarded + excluded.xp_awarded;

  insert into public.student_rewards(user_id)
  values (auth.uid())
  on conflict (user_id) do nothing;

  select rewards.xp, rewards.level
    into v_total_xp, v_previous_level
  from public.student_rewards as rewards
  where rewards.user_id = auth.uid()
  for update;

  if v_xp_award > 0 then
    update public.student_rewards as rewards
    set xp = rewards.xp + v_xp_award,
        level = greatest(
          rewards.level,
          floor((rewards.xp + v_xp_award) / 100.0)::integer + 1
        )
    where rewards.user_id = auth.uid()
    returning rewards.xp, rewards.level into v_total_xp, v_current_level;
  else
    v_current_level := v_previous_level;
  end if;

  return query select
    v_score,
    v_total,
    v_correct_indices,
    v_xp_award,
    v_total_xp,
    v_current_level,
    v_current_level > v_previous_level,
    v_best_score;
end;
$$;

revoke all on function public.submit_study_space_quiz_attempt(uuid, jsonb) from public;
grant execute on function public.submit_study_space_quiz_attempt(uuid, jsonb) to authenticated;

-- A summary or quiz is derived from its source resource. Removing the source
-- from a study space must remove those derived artifacts as well. Quiz
-- attempts already cascade from their quiz, so they are removed in the same
-- operation and cannot remain attached to a missing quiz.

alter table public.study_space_summaries
  drop constraint if exists study_space_summaries_resource_id_fkey;

alter table public.study_space_summaries
  add constraint study_space_summaries_resource_id_fkey
  foreign key (resource_id)
  references public.study_space_resources(id)
  on delete cascade;

alter table public.study_space_quizzes
  drop constraint if exists study_space_quizzes_resource_id_fkey;

alter table public.study_space_quizzes
  add constraint study_space_quizzes_resource_id_fkey
  foreign key (resource_id)
  references public.study_space_resources(id)
  on delete cascade;

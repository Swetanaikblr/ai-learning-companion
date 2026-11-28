-- =============================================================================
-- 0600 Assessments: quizzes (auto-graded) and subjective tests (manual/AI graded)
--
-- Answer keys, model answers and rubrics live in separate tables that only
-- parents and the server can read, so a child can never fetch the answers.
-- Scores and marks are computed or protected by triggers, so a child cannot
-- grade their own work through the API.
-- =============================================================================

-- True for the service role and for a parent of the given child.
create function private.is_privileged_for_child(target_child_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_service_role() or private.is_parent_of_child(target_child_id);
$$;

-- -----------------------------------------------------------------------------
-- Quizzes
-- -----------------------------------------------------------------------------
create table public.quizzes (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  description text,
  subject_id uuid references academic.subjects (id) on delete set null,
  chapter_id uuid references academic.chapters (id) on delete set null,
  topic_id uuid references academic.topics (id) on delete set null,
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  source text not null default 'ai_generated' check (source in ('ai_generated', 'parent_created', 'question_bank')),
  status text not null default 'published' check (status in ('draft', 'published', 'archived')),
  time_limit_minutes smallint check (time_limit_minutes between 1 and 300),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, child_id)
);

create table public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null,
  child_id uuid not null,
  position smallint not null check (position > 0),
  question_type text not null
    check (question_type in ('single_choice', 'multiple_choice', 'true_false', 'numeric', 'short_answer')),
  prompt text not null,
  -- choices shown to the child, e.g. [{"id":"a","text":"..."}]
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  hint text,
  points numeric(6, 2) not null default 1 check (points > 0),
  created_at timestamptz not null default now(),
  unique (quiz_id, position),
  unique (id, child_id),
  foreign key (quiz_id, child_id) references public.quizzes (id, child_id) on delete cascade
);

-- Hidden from children.
create table public.quiz_answer_keys (
  question_id uuid primary key,
  child_id uuid not null,
  -- "b" | ["a","c"] | true | 42 | "photosynthesis"
  correct_answer jsonb not null,
  explanation text,
  foreign key (question_id, child_id) references public.quiz_questions (id, child_id) on delete cascade
);

create table public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null,
  child_id uuid not null,
  status text not null default 'in_progress' check (status in ('in_progress', 'submitted', 'graded')),
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  score numeric(8, 2),
  max_score numeric(8, 2),
  percentage numeric(5, 2) generated always as (
    case when max_score > 0 then round(score / max_score * 100, 2) end
  ) stored,
  time_spent_seconds integer check (time_spent_seconds >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, child_id),
  foreign key (quiz_id, child_id) references public.quizzes (id, child_id) on delete cascade
);

create table public.quiz_attempt_answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null,
  question_id uuid not null,
  child_id uuid not null,
  response jsonb,
  is_correct boolean,
  points_awarded numeric(6, 2) check (points_awarded >= 0),
  answered_at timestamptz not null default now(),
  unique (attempt_id, question_id),
  foreign key (attempt_id, child_id) references public.quiz_attempts (id, child_id) on delete cascade,
  foreign key (question_id, child_id) references public.quiz_questions (id, child_id) on delete cascade
);

create index quizzes_child_idx on public.quizzes (child_id, created_at desc);
create index quiz_attempts_child_idx on public.quiz_attempts (child_id, started_at desc);
create index quiz_attempts_quiz_idx on public.quiz_attempts (quiz_id);
create index quiz_attempt_answers_question_idx on public.quiz_attempt_answers (question_id);

-- Grade one answer against its key. NULL = needs manual/AI grading.
create function private.grade_quiz_response(question_type text, response jsonb, correct jsonb)
returns boolean
language plpgsql immutable set search_path = ''
as $$
begin
  if response is null or correct is null then
    return null;
  end if;
  case question_type
    when 'single_choice', 'true_false' then
      return response = correct;
    when 'multiple_choice' then
      if jsonb_typeof(response) <> 'array' or jsonb_typeof(correct) <> 'array' then
        return false;
      end if;
      return (select coalesce(jsonb_agg(v order by v), '[]') from jsonb_array_elements(response) v)
           = (select coalesce(jsonb_agg(v order by v), '[]') from jsonb_array_elements(correct) v);
    when 'numeric' then
      begin
        return abs((response #>> '{}')::numeric - (correct #>> '{}')::numeric) < 0.0001;
      exception when others then
        return false;
      end;
    else
      return null; -- short_answer
  end case;
end;
$$;

-- Validates and auto-grades answers. Children cannot set their own marks or
-- change answers after submitting.
create function private.prepare_quiz_answer()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  attempt record;
  question record;
  key_answer jsonb;
  privileged boolean := private.is_privileged_for_child(new.child_id);
begin
  select a.quiz_id, a.status into attempt from public.quiz_attempts a where a.id = new.attempt_id;
  select q.quiz_id, q.question_type, q.points into question from public.quiz_questions q where q.id = new.question_id;

  if question.quiz_id is distinct from attempt.quiz_id then
    raise exception 'question does not belong to this quiz' using errcode = '23514';
  end if;

  if not privileged then
    if attempt.status <> 'in_progress' then
      raise exception 'answers cannot be changed after the quiz is submitted' using errcode = '42501';
    end if;
    select k.correct_answer into key_answer from public.quiz_answer_keys k where k.question_id = new.question_id;
    new.is_correct := private.grade_quiz_response(question.question_type, new.response, key_answer);
    new.points_awarded := case when new.is_correct is null then null
                               when new.is_correct then question.points else 0 end;
  elsif new.is_correct is null and new.points_awarded is null then
    select k.correct_answer into key_answer from public.quiz_answer_keys k where k.question_id = new.question_id;
    new.is_correct := private.grade_quiz_response(question.question_type, new.response, key_answer);
    new.points_awarded := case when new.is_correct is null then null
                               when new.is_correct then question.points else 0 end;
  end if;

  new.answered_at := now();
  return new;
end;
$$;

create trigger prepare_quiz_answer before insert or update on public.quiz_attempt_answers
  for each row execute function private.prepare_quiz_answer();

-- Computes the score whenever an attempt is submitted; children may only
-- start attempts and move them from in_progress to submitted.
create function private.prepare_quiz_attempt()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  privileged boolean := private.is_privileged_for_child(new.child_id);
  ungraded integer;
begin
  if tg_op = 'INSERT' then
    if not privileged then
      new.status := 'in_progress';
      new.started_at := now();
      new.submitted_at := null;
      new.score := null;
      new.max_score := null;
    end if;
    return new;
  end if;

  if not privileged then
    if old.status <> 'in_progress' then
      raise exception 'a submitted attempt cannot be changed' using errcode = '42501';
    end if;
    if new.status not in ('in_progress', 'submitted') then
      raise exception 'children can only submit an attempt' using errcode = '42501';
    end if;
    new.quiz_id := old.quiz_id;
    new.started_at := old.started_at;
  end if;

  if new.status in ('submitted', 'graded') then
    new.submitted_at := coalesce(old.submitted_at, now());
    select coalesce(sum(q.points), 0) into new.max_score
      from public.quiz_questions q where q.quiz_id = new.quiz_id;
    select coalesce(sum(a.points_awarded), 0) into new.score
      from public.quiz_attempt_answers a where a.attempt_id = new.id;
    select count(*) into ungraded
      from public.quiz_questions q
      left join public.quiz_attempt_answers a on a.question_id = q.id and a.attempt_id = new.id
      where q.quiz_id = new.quiz_id and a.id is not null and a.is_correct is null;
    new.status := case when ungraded = 0 then 'graded' else 'submitted' end;
  elsif not privileged then
    new.score := old.score;
    new.max_score := old.max_score;
  end if;

  return new;
end;
$$;

create trigger prepare_quiz_attempt before insert or update on public.quiz_attempts
  for each row execute function private.prepare_quiz_attempt();

-- -----------------------------------------------------------------------------
-- Subjective tests
-- -----------------------------------------------------------------------------
create table public.subjective_tests (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  instructions text,
  subject_id uuid references academic.subjects (id) on delete set null,
  chapter_id uuid references academic.chapters (id) on delete set null,
  topic_id uuid references academic.topics (id) on delete set null,
  source text not null default 'ai_generated' check (source in ('ai_generated', 'parent_created', 'question_bank')),
  status text not null default 'assigned' check (status in ('draft', 'assigned', 'closed')),
  due_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, child_id)
);

create table public.subjective_questions (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null,
  child_id uuid not null,
  position smallint not null check (position > 0),
  prompt text not null,
  max_marks numeric(6, 2) not null check (max_marks > 0),
  word_limit integer check (word_limit > 0),
  guidance text,
  created_at timestamptz not null default now(),
  unique (test_id, position),
  unique (id, child_id),
  foreign key (test_id, child_id) references public.subjective_tests (id, child_id) on delete cascade
);

-- Hidden from children.
create table public.subjective_answer_keys (
  question_id uuid primary key,
  child_id uuid not null,
  model_answer text,
  rubric jsonb not null default '[]'::jsonb,
  foreign key (question_id, child_id) references public.subjective_questions (id, child_id) on delete cascade
);

create table public.subjective_submissions (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null,
  child_id uuid not null,
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'under_review', 'graded', 'returned')),
  submitted_at timestamptz,
  total_marks_awarded numeric(8, 2),
  overall_feedback text,
  graded_by text check (graded_by in ('ai', 'parent', 'teacher')),
  graded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (test_id),
  unique (id, child_id),
  foreign key (test_id, child_id) references public.subjective_tests (id, child_id) on delete cascade
);

create table public.subjective_answers (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null,
  question_id uuid not null,
  child_id uuid not null,
  answer_text text,
  -- photo of handwritten work etc.; FK added in 0700 (media_assets)
  attachment_media_id uuid,
  marks_awarded numeric(6, 2) check (marks_awarded >= 0),
  feedback text,
  ai_feedback jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (submission_id, question_id),
  foreign key (submission_id, child_id) references public.subjective_submissions (id, child_id) on delete cascade,
  foreign key (question_id, child_id) references public.subjective_questions (id, child_id) on delete cascade
);

create index subjective_tests_child_idx on public.subjective_tests (child_id, created_at desc);
create index subjective_answers_question_idx on public.subjective_answers (question_id);

-- Children write answers only while the submission is a draft, and never marks.
create function private.prepare_subjective_answer()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  submission record;
  question record;
begin
  select s.test_id, s.status into submission from public.subjective_submissions s where s.id = new.submission_id;
  select q.test_id, q.max_marks into question from public.subjective_questions q where q.id = new.question_id;

  if question.test_id is distinct from submission.test_id then
    raise exception 'question does not belong to this test' using errcode = '23514';
  end if;
  if new.marks_awarded is not null and new.marks_awarded > question.max_marks then
    raise exception 'marks exceed the maximum for this question' using errcode = '23514';
  end if;

  if not private.is_privileged_for_child(new.child_id) then
    if submission.status <> 'draft' then
      raise exception 'answers cannot be changed after submission' using errcode = '42501';
    end if;
    if tg_op = 'INSERT' then
      new.marks_awarded := null;
      new.feedback := null;
      new.ai_feedback := null;
    else
      new.marks_awarded := old.marks_awarded;
      new.feedback := old.feedback;
      new.ai_feedback := old.ai_feedback;
    end if;
  end if;
  return new;
end;
$$;

create trigger prepare_subjective_answer before insert or update on public.subjective_answers
  for each row execute function private.prepare_subjective_answer();

-- Children may only create a draft and submit it; grading fields are protected.
create function private.prepare_subjective_submission()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if private.is_privileged_for_child(new.child_id) then
    if new.status = 'graded' and new.graded_at is null then
      new.graded_at := now();
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.submitted_at := null;
  else
    if old.status <> 'draft' then
      raise exception 'a submitted test cannot be changed' using errcode = '42501';
    end if;
    if new.status not in ('draft', 'submitted') then
      raise exception 'children can only submit a test' using errcode = '42501';
    end if;
    new.test_id := old.test_id;
    if new.status = 'submitted' then
      new.submitted_at := now();
    end if;
  end if;

  new.total_marks_awarded := case when tg_op = 'UPDATE' then old.total_marks_awarded end;
  new.overall_feedback := case when tg_op = 'UPDATE' then old.overall_feedback end;
  new.graded_by := case when tg_op = 'UPDATE' then old.graded_by end;
  new.graded_at := case when tg_op = 'UPDATE' then old.graded_at end;
  return new;
end;
$$;

create trigger prepare_subjective_submission before insert or update on public.subjective_submissions
  for each row execute function private.prepare_subjective_submission();

create trigger set_updated_at before update on public.quizzes
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.quiz_attempts
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.subjective_tests
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.subjective_submissions
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.subjective_answers
  for each row execute function private.set_updated_at();

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.quizzes enable row level security;
alter table public.quiz_questions enable row level security;
alter table public.quiz_answer_keys enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.quiz_attempt_answers enable row level security;
alter table public.subjective_tests enable row level security;
alter table public.subjective_questions enable row level security;
alter table public.subjective_answer_keys enable row level security;
alter table public.subjective_submissions enable row level security;
alter table public.subjective_answers enable row level security;

-- quizzes: parents manage; the child sees published ones
create policy "Parents read quizzes; the child reads published quizzes" on public.quizzes
  for select to authenticated
  using (private.is_parent_of_child(child_id) or (private.is_child_self(child_id) and status <> 'draft'));
create policy "Parents create quizzes" on public.quizzes
  for insert to authenticated with check (private.is_parent_of_child(child_id));
create policy "Parents update quizzes" on public.quizzes
  for update to authenticated
  using (private.is_parent_of_child(child_id)) with check (private.is_parent_of_child(child_id));
create policy "Parents delete quizzes" on public.quizzes
  for delete to authenticated using (private.is_parent_of_child(child_id));

create policy "Parents read questions; the child reads published questions" on public.quiz_questions
  for select to authenticated
  using (
    private.is_parent_of_child(child_id)
    or (private.is_child_self(child_id)
        and exists (select 1 from public.quizzes q where q.id = quiz_id and q.status <> 'draft'))
  );
create policy "Parents manage questions" on public.quiz_questions
  for all to authenticated
  using (private.is_parent_of_child(child_id)) with check (private.is_parent_of_child(child_id));

create policy "Only parents access answer keys" on public.quiz_answer_keys
  for all to authenticated
  using (private.is_parent_of_child(child_id)) with check (private.is_parent_of_child(child_id));

create policy "Parents and the child read attempts" on public.quiz_attempts
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents and the child start attempts" on public.quiz_attempts
  for insert to authenticated with check (private.can_access_child(child_id));
create policy "Parents and the child update attempts" on public.quiz_attempts
  for update to authenticated
  using (private.can_access_child(child_id)) with check (private.can_access_child(child_id));
create policy "Parents delete attempts" on public.quiz_attempts
  for delete to authenticated using (private.is_parent_of_child(child_id));

create policy "Parents and the child read attempt answers" on public.quiz_attempt_answers
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents and the child save attempt answers" on public.quiz_attempt_answers
  for insert to authenticated with check (private.can_access_child(child_id));
create policy "Parents and the child update attempt answers" on public.quiz_attempt_answers
  for update to authenticated
  using (private.can_access_child(child_id)) with check (private.can_access_child(child_id));
create policy "Parents delete attempt answers" on public.quiz_attempt_answers
  for delete to authenticated using (private.is_parent_of_child(child_id));

-- subjective tests: same pattern
create policy "Parents read tests; the child reads assigned tests" on public.subjective_tests
  for select to authenticated
  using (private.is_parent_of_child(child_id) or (private.is_child_self(child_id) and status <> 'draft'));
create policy "Parents create tests" on public.subjective_tests
  for insert to authenticated with check (private.is_parent_of_child(child_id));
create policy "Parents update tests" on public.subjective_tests
  for update to authenticated
  using (private.is_parent_of_child(child_id)) with check (private.is_parent_of_child(child_id));
create policy "Parents delete tests" on public.subjective_tests
  for delete to authenticated using (private.is_parent_of_child(child_id));

create policy "Parents read questions; the child reads assigned questions" on public.subjective_questions
  for select to authenticated
  using (
    private.is_parent_of_child(child_id)
    or (private.is_child_self(child_id)
        and exists (select 1 from public.subjective_tests t where t.id = test_id and t.status <> 'draft'))
  );
create policy "Parents manage subjective questions" on public.subjective_questions
  for all to authenticated
  using (private.is_parent_of_child(child_id)) with check (private.is_parent_of_child(child_id));

create policy "Only parents access model answers" on public.subjective_answer_keys
  for all to authenticated
  using (private.is_parent_of_child(child_id)) with check (private.is_parent_of_child(child_id));

create policy "Parents and the child read submissions" on public.subjective_submissions
  for select to authenticated using (private.can_access_child(child_id));
create policy "The child starts a submission" on public.subjective_submissions
  for insert to authenticated with check (private.can_access_child(child_id));
create policy "Parents and the child update submissions" on public.subjective_submissions
  for update to authenticated
  using (private.can_access_child(child_id)) with check (private.can_access_child(child_id));
create policy "Parents delete submissions" on public.subjective_submissions
  for delete to authenticated using (private.is_parent_of_child(child_id));

create policy "Parents and the child read subjective answers" on public.subjective_answers
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents and the child write subjective answers" on public.subjective_answers
  for insert to authenticated with check (private.can_access_child(child_id));
create policy "Parents and the child update subjective answers" on public.subjective_answers
  for update to authenticated
  using (private.can_access_child(child_id)) with check (private.can_access_child(child_id));
create policy "Parents delete subjective answers" on public.subjective_answers
  for delete to authenticated using (private.is_parent_of_child(child_id));

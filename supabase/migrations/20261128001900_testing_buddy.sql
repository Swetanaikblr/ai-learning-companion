-- =============================================================================
-- 1900 Testing buddy (question papers)
--
-- A parent picks a subject, chapters, total marks and duration; the AI writes a
-- school-style paper (sections A/B/C) stored as subjective_questions with model
-- answers in subjective_answer_keys. The parent downloads the PDF, marks it as
-- printed and schedules the exam. The test stays 'draft' (hidden from the child)
-- until it is printed and scheduled, then becomes 'assigned'.
-- =============================================================================

alter table public.subjective_tests
  add column grade_id smallint,
  add column chapter_ids uuid[] not null default '{}',
  add column total_marks smallint check (total_marks between 1 and 200),
  add column duration_minutes smallint check (duration_minutes between 5 and 300),
  add column generated_at timestamptz,
  add column print_ready_at timestamptz,
  add column scheduled_at timestamptz;

alter table public.subjective_questions
  add column section text check (section in ('A', 'B', 'C', 'D')),
  add column question_type text not null default 'short'
    check (question_type in ('mcq', 'fill_blank', 'true_false', 'short', 'long')),
  add column options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  add column answer_lines smallint not null default 4 check (answer_lines between 0 and 40);

create index subjective_tests_schedule_idx on public.subjective_tests (child_id, scheduled_at) where status = 'assigned';

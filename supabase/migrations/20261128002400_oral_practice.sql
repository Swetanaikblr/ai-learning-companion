-- =============================================================================
-- 2400 Oral practice from study materials
--
-- When a parent uploads school notes, the AI finds the question/answer pairs in
-- them (e.g. "What are nutrients?" -> "Components of food required for a
-- healthy body") and saves them in family_documents.qa. In Kids mode the
-- companion asks them out loud, the child answers, and the answer is checked
-- against the teacher's answer. Each round is saved in practice_attempts.
-- =============================================================================

alter table public.family_documents
  -- [{q, a, from: "notes" | "ai"}]: "ai" when the notes had a question without an answer.
  add column qa jsonb check (qa is null or jsonb_typeof(qa) = 'array');

create table public.practice_attempts (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  document_ids uuid[] not null default '{}' check (cardinality(document_ids) between 1 and 30),
  title text not null check (char_length(title) between 1 and 200),
  asked smallint not null default 0 check (asked between 0 and 200),
  correct smallint not null default 0 check (correct between 0 and 200),
  partly smallint not null default 0 check (partly between 0 and 200),
  -- [{q, expected, answer, verdict, feedback}]
  answers jsonb not null default '[]'::jsonb check (jsonb_typeof(answers) = 'array'),
  created_at timestamptz not null default now(),
  constraint practice_attempts_counts check (correct + partly <= asked)
);
create index practice_attempts_child_idx on public.practice_attempts (child_id, created_at desc);

alter table public.practice_attempts enable row level security;
-- Written by the server for the verified Kids-mode child; parents and the child read.
create policy "Parents and the child read practice" on public.practice_attempts
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents delete practice" on public.practice_attempts
  for delete to authenticated using (private.is_parent_of_child(child_id));
grant select, delete on public.practice_attempts to authenticated;
grant all on public.practice_attempts to service_role;

-- Time spent practising shows on the parent dashboard.
alter table public.app_usage drop constraint app_usage_module_check;
alter table public.app_usage add constraint app_usage_module_check
  check (module in ('home', 'chat', 'study', 'quiz', 'watch', 'move', 'test', 'draw', 'practice'));

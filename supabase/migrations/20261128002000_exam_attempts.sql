-- =============================================================================
-- 2000 Testing buddy: the child's exam
--
-- At the scheduled time Kids mode rings an alarm. The parent hands over the
-- printed paper and the child starts the timer (started_at, time_up_at). When
-- time is up the child photographs the answer sheets (photo_paths, uploaded_at;
-- 5 minutes are allowed, later uploads are kept and flagged). The AI reads the
-- handwriting into `reading`, asks the child about unclear words, then marks
-- each answer in subjective_answers.
--
-- stage: writing -> uploading -> reading -> checking -> marking -> marked
-- (status keeps its meaning: draft until the photos are sent, then submitted,
-- under_review while the AI works, graded at the end).
--
-- Kids mode writes through the server (service role), which is privileged in the
-- triggers from 0600; parents keep their existing row-level access.
-- =============================================================================

alter table public.subjective_submissions
  add column stage text not null default 'writing'
    check (stage in ('writing', 'uploading', 'reading', 'checking', 'marking', 'marked')),
  add column started_at timestamptz,
  add column time_up_at timestamptz,
  add column uploaded_at timestamptz,
  add column photo_paths text[] not null default '{}' check (cardinality(photo_paths) <= 12),
  -- [{position, text, unclear: [{id, word, options[], context, chosen}]}]
  add column reading jsonb not null default '[]'::jsonb check (jsonb_typeof(reading) = 'array'),
  add constraint subjective_submissions_time_order check (time_up_at is null or started_at is null or time_up_at > started_at);

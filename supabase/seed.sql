-- =============================================================================
-- LOCAL DEVELOPMENT SEED - FICTIONAL TEST DATA ONLY
--
-- Runs on `supabase db reset` (local stack). It is NOT applied by
-- `supabase db push`, so it never reaches a hosted/production project.
-- Every person, email and record below is invented. Emails use the reserved
-- example.com domain. Local test password for all accounts: TestPassword!2026
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Test accounts
--   parent.alpha@example.com  parent of Test Family Alpha
--   child.alpha@example.com   child login for Aarav (Family Alpha)
--   parent.beta@example.com   parent of Test Family Beta
-- -----------------------------------------------------------------------------
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  extensions.crypt('TestPassword!2026', extensions.gen_salt('bf')), now(),
  u.app_meta, jsonb_build_object('full_name', u.full_name), now(), now(), '', '', '', ''
from (values
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'parent.alpha@example.com', 'Asha Testparent',
   '{"provider":"email","providers":["email"],"account_type":"parent"}'::jsonb),
  ('a0000000-0000-4000-8000-000000000002'::uuid, 'child.alpha@example.com', 'Aarav Testchild',
   '{"provider":"email","providers":["email"],"account_type":"child"}'::jsonb),
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'parent.beta@example.com', 'Bina Testparent',
   '{"provider":"email","providers":["email"],"account_type":"parent"}'::jsonb),
  ('ad000000-0000-4000-8000-000000000001'::uuid, 'content.admin@example.com', 'Charu Testadmin',
   '{"provider":"email","providers":["email"],"account_type":"parent"}'::jsonb)
) as u (id, email, full_name, app_meta);

-- Fictional platform administrator (manages the CBSE content repository at /admin/content).
insert into public.platform_admins (user_id, note)
values ('ad000000-0000-4000-8000-000000000001', 'Seed administrator for local testing');

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
from auth.users u
where u.email like '%@example.com';

-- -----------------------------------------------------------------------------
-- Families, members and children
-- -----------------------------------------------------------------------------
insert into public.families (id, name, created_by) values
  ('f0000000-0000-4000-8000-00000000000a', 'Test Family Alpha', 'a0000000-0000-4000-8000-000000000001'),
  ('f0000000-0000-4000-8000-00000000000b', 'Test Family Beta',  'b0000000-0000-4000-8000-000000000001');

insert into public.family_members (family_id, user_id, role) values
  ('f0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001', 'parent'),
  ('f0000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-000000000001', 'parent');

-- Aarav has a login (membership row is created by trigger); Meera and Kabir do not.
insert into public.child_profiles (id, family_id, user_id, first_name, last_name, date_of_birth, grade_id, school_name) values
  ('c0000000-0000-4000-8000-0000000000a1', 'f0000000-0000-4000-8000-00000000000a',
   'a0000000-0000-4000-8000-000000000002', 'Aarav', 'Testchild', '2014-03-14', 7, 'Example Public School'),
  ('c0000000-0000-4000-8000-0000000000a2', 'f0000000-0000-4000-8000-00000000000a',
   null, 'Meera', 'Testchild', '2012-08-02', 9, 'Example Public School'),
  ('c0000000-0000-4000-8000-0000000000b1', 'f0000000-0000-4000-8000-00000000000b',
   null, 'Kabir', 'Samplekid', '2015-01-20', 6, 'Sample Vidyalaya');

update public.child_preferences
set learning_style = 'visual', tutor_tone = 'playful', daily_screen_time_limit_minutes = 90,
    quiet_hours_start = '21:00', quiet_hours_end = '07:00'
where child_id = 'c0000000-0000-4000-8000-0000000000a1';

insert into public.child_interests (child_id, interest, category, level) values
  ('c0000000-0000-4000-8000-0000000000a1', 'Space and planets', 'subject', 5),
  ('c0000000-0000-4000-8000-0000000000a1', 'Cricket', 'sport', 4),
  ('c0000000-0000-4000-8000-0000000000a1', 'Sketching', 'art', 3),
  ('c0000000-0000-4000-8000-0000000000a2', 'Robotics', 'technology', 4),
  ('c0000000-0000-4000-8000-0000000000b1', 'Comics', 'reading', 4);

-- -----------------------------------------------------------------------------
-- Fictional chapters and topics (placeholder curriculum content for testing)
-- -----------------------------------------------------------------------------
insert into academic.chapters (id, subject_id, chapter_number, title, summary)
select v.id, s.id, v.num, v.title, v.summary
from (values
  ('d0000000-0000-4000-8000-000000000071'::uuid, 7::smallint, 'MATH', 1, 'Test Chapter: Working with Integers', 'Placeholder chapter for development.'),
  ('d0000000-0000-4000-8000-000000000072'::uuid, 7::smallint, 'SCI',  1, 'Test Chapter: Living Things Around Us', 'Placeholder chapter for development.'),
  ('d0000000-0000-4000-8000-000000000091'::uuid, 9::smallint, 'MATH', 1, 'Test Chapter: Number Systems Practice', 'Placeholder chapter for development.'),
  ('d0000000-0000-4000-8000-000000000061'::uuid, 6::smallint, 'MATH', 1, 'Test Chapter: Counting and Patterns', 'Placeholder chapter for development.')
) as v (id, grade_id, code, num, title, summary)
join academic.subjects s on s.grade_id = v.grade_id and s.code = v.code;

insert into academic.topics (id, chapter_id, topic_number, title, learning_objectives, estimated_minutes, difficulty) values
  ('e0000000-0000-4000-8000-000000000711', 'd0000000-0000-4000-8000-000000000071', 1, 'Test Topic: Adding negative numbers',
   array['Add two integers with different signs'], 20, 2),
  ('e0000000-0000-4000-8000-000000000712', 'd0000000-0000-4000-8000-000000000071', 2, 'Test Topic: Multiplying integers',
   array['Apply sign rules for multiplication'], 25, 3),
  ('e0000000-0000-4000-8000-000000000721', 'd0000000-0000-4000-8000-000000000072', 1, 'Test Topic: How plants make food',
   array['Describe inputs and outputs of food-making in plants'], 30, 2),
  ('e0000000-0000-4000-8000-000000000911', 'd0000000-0000-4000-8000-000000000091', 1, 'Test Topic: Rational numbers on a number line',
   array['Place rational numbers on a number line'], 30, 3),
  ('e0000000-0000-4000-8000-000000000611', 'd0000000-0000-4000-8000-000000000061', 1, 'Test Topic: Spotting number patterns',
   array['Continue simple number sequences'], 20, 1);

-- -----------------------------------------------------------------------------
-- Timetable (plan) and activity (actual)
-- -----------------------------------------------------------------------------
insert into public.timetable_entries (id, child_id, title, activity_type, subject_id, day_of_week, start_time, end_time, created_by)
select v.id, 'c0000000-0000-4000-8000-0000000000a1', v.title, v.kind::public.activity_type,
       (select s.id from academic.subjects s where s.grade_id = 7 and s.code = v.code),
       v.dow, v.st::time, v.et::time, 'a0000000-0000-4000-8000-000000000001'
from (values
  ('70000000-0000-4000-8000-000000000001'::uuid, 'School',             'school',     null,   1, '08:00', '14:00'),
  ('70000000-0000-4000-8000-000000000002'::uuid, 'Maths practice',     'self_study', 'MATH', 1, '17:00', '17:45'),
  ('70000000-0000-4000-8000-000000000003'::uuid, 'Cricket',            'sport',      null,   1, '18:00', '19:00'),
  ('70000000-0000-4000-8000-000000000004'::uuid, 'Science reading',    'reading',    'SCI',  2, '17:00', '17:30'),
  ('70000000-0000-4000-8000-000000000005'::uuid, 'Sleep',              'sleep',      null,   1, '21:30', '23:59')
) as v (id, title, kind, code, dow, st, et);

insert into public.activity_logs (child_id, timetable_entry_id, activity_type, title, subject_id, topic_id, started_at, ended_at, source, mood, recorded_by)
values
  ('c0000000-0000-4000-8000-0000000000a1', '70000000-0000-4000-8000-000000000002', 'self_study', 'Maths practice',
   (select id from academic.subjects where grade_id = 7 and code = 'MATH'), 'e0000000-0000-4000-8000-000000000711',
   now() - interval '1 day' - interval '50 minutes', now() - interval '1 day' - interval '15 minutes', 'app', 4,
   'a0000000-0000-4000-8000-000000000002'),
  ('c0000000-0000-4000-8000-0000000000a1', '70000000-0000-4000-8000-000000000003', 'sport', 'Cricket', null, null,
   now() - interval '1 day', now() - interval '1 day' + interval '40 minutes', 'manual', 5,
   'a0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-0000000000b1', null, 'reading', 'Comic reading', null, null,
   now() - interval '2 hours', now() - interval '90 minutes', 'manual', 4, 'b0000000-0000-4000-8000-000000000001');

-- -----------------------------------------------------------------------------
-- Health reminders
-- -----------------------------------------------------------------------------
insert into public.health_reminders (id, child_id, reminder_type, title, message, schedule_kind, interval_minutes, times_of_day, created_by) values
  ('80000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1', 'eye_rest', 'Look away from the screen',
   'Look at something far away for 20 seconds.', 'interval', 20, '{}', 'a0000000-0000-4000-8000-000000000001'),
  ('80000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-0000000000a1', 'water', 'Drink some water',
   null, 'fixed_times', null, array['10:00', '16:00']::time[], 'a0000000-0000-4000-8000-000000000001'),
  ('80000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-0000000000b1', 'stretch', 'Stretch break',
   null, 'interval', 45, '{}', 'b0000000-0000-4000-8000-000000000001');

insert into public.health_reminder_events (reminder_id, child_id, scheduled_for, delivered_at, acknowledged_at, status) values
  ('80000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1',
   now() - interval '1 day', now() - interval '1 day', now() - interval '1 day' + interval '1 minute', 'acknowledged');

-- -----------------------------------------------------------------------------
-- Study session, progress and a tutor conversation
-- -----------------------------------------------------------------------------
insert into public.study_sessions (id, child_id, subject_id, topic_id, timetable_entry_id, status, planned_minutes, started_at, ended_at, focus_minutes, self_rating)
values ('90000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1',
        (select id from academic.subjects where grade_id = 7 and code = 'MATH'), 'e0000000-0000-4000-8000-000000000711',
        '70000000-0000-4000-8000-000000000002', 'completed', 45,
        now() - interval '1 day' - interval '50 minutes', now() - interval '1 day' - interval '15 minutes', 30, 4);

insert into public.topic_progress (child_id, topic_id, status, mastery_score, time_spent_minutes, sessions_count, last_studied_at, next_review_at) values
  ('c0000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000711', 'practising', 65, 35, 1, now() - interval '1 day', now() + interval '2 days'),
  ('c0000000-0000-4000-8000-0000000000b1', 'e0000000-0000-4000-8000-000000000611', 'learning', 30, 20, 1, now() - interval '3 days', now() + interval '1 day');

insert into public.conversations (id, child_id, study_session_id, title, mode, topic_id)
values ('91000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1',
        '90000000-0000-4000-8000-000000000001', 'Adding negative numbers', 'tutor', 'e0000000-0000-4000-8000-000000000711');

insert into public.conversation_messages (conversation_id, child_id, role, content, model, created_at) values
  ('91000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1', 'user',
   'What is -3 + 5?', null, now() - interval '1 day' - interval '40 minutes'),
  ('91000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1', 'assistant',
   'Start at -3 on the number line and move 5 steps right. Where do you land?', 'claude-opus-5-5',
   now() - interval '1 day' - interval '39 minutes');

-- -----------------------------------------------------------------------------
-- A quiz with answer keys and a graded attempt
-- -----------------------------------------------------------------------------
insert into public.quizzes (id, child_id, title, topic_id, difficulty, source, created_by)
values ('92000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1', 'Integers quick check',
        'e0000000-0000-4000-8000-000000000711', 'easy', 'parent_created', 'a0000000-0000-4000-8000-000000000001');

insert into public.quiz_questions (id, quiz_id, child_id, position, question_type, prompt, options, points) values
  ('92100000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1',
   1, 'single_choice', 'What is -3 + 5?', '[{"id":"a","text":"-8"},{"id":"b","text":"2"},{"id":"c","text":"8"}]', 1),
  ('92100000-0000-4000-8000-000000000002', '92000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1',
   2, 'numeric', 'What is -4 x 3?', '[]', 1),
  ('92100000-0000-4000-8000-000000000003', '92000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1',
   3, 'true_false', 'The sum of two negative integers is always negative.', '[]', 1);

insert into public.quiz_answer_keys (question_id, child_id, correct_answer, explanation) values
  ('92100000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1', '"b"', 'Moving 5 right from -3 lands on 2.'),
  ('92100000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-0000000000a1', '-12', 'A negative times a positive is negative.'),
  ('92100000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-0000000000a1', 'true', 'Both values move further left.');

insert into public.quiz_attempts (id, quiz_id, child_id, started_at)
values ('92200000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-0000000000a1', now() - interval '1 day' - interval '20 minutes');

insert into public.quiz_attempt_answers (attempt_id, question_id, child_id, response) values
  ('92200000-0000-4000-8000-000000000001', '92100000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1', '"b"'),
  ('92200000-0000-4000-8000-000000000001', '92100000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-0000000000a1', '12'),
  ('92200000-0000-4000-8000-000000000001', '92100000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-0000000000a1', 'true');

update public.quiz_attempts set status = 'submitted', time_spent_seconds = 240
where id = '92200000-0000-4000-8000-000000000001';

-- -----------------------------------------------------------------------------
-- A subjective test with a draft submission
-- -----------------------------------------------------------------------------
insert into public.subjective_tests (id, child_id, title, instructions, topic_id, source, due_at, created_by)
values ('93000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1', 'Explain integer addition',
        'Answer in your own words.', 'e0000000-0000-4000-8000-000000000711', 'parent_created',
        now() + interval '3 days', 'a0000000-0000-4000-8000-000000000001');

insert into public.subjective_questions (id, test_id, child_id, position, prompt, max_marks, word_limit) values
  ('93100000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1',
   1, 'Explain, using a number line, how to add -6 and 4.', 5, 120);

insert into public.subjective_answer_keys (question_id, child_id, model_answer, rubric) values
  ('93100000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1',
   'Start at -6 and move 4 steps right to reach -2.',
   '[{"criterion":"Uses the number line","marks":2},{"criterion":"Correct direction","marks":2},{"criterion":"Correct answer","marks":1}]');

insert into public.subjective_submissions (id, test_id, child_id)
values ('93200000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1');

insert into public.subjective_answers (submission_id, question_id, child_id, answer_text) values
  ('93200000-0000-4000-8000-000000000001', '93100000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1',
   'I start at -6 and jump 4 to the right so I land on -2.');

-- -----------------------------------------------------------------------------
-- Documents, media metadata and notifications
-- -----------------------------------------------------------------------------
insert into public.family_documents (family_id, child_id, title, document_type, topic_id, storage_path, mime_type, size_bytes, status, uploaded_by)
values ('f0000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-0000000000a1', 'My integer notes (test file)', 'notes',
        'e0000000-0000-4000-8000-000000000711',
        'f0000000-0000-4000-8000-00000000000a/c0000000-0000-4000-8000-0000000000a1/integer-notes.pdf',
        'application/pdf', 52000, 'pending', 'a0000000-0000-4000-8000-000000000001');

insert into public.media_assets (family_id, child_id, kind, title, storage_path, mime_type, size_bytes, width, height, duration_seconds, topic_id, metadata, created_by) values
  ('f0000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-0000000000a1', 'drawing', 'Number line sketch (test)',
   'f0000000-0000-4000-8000-00000000000a/c0000000-0000-4000-8000-0000000000a1/number-line.png', 'image/png', 84000, 1200, 800, null,
   'e0000000-0000-4000-8000-000000000711', '{"canvas":"sketchpad","strokes":42}', 'a0000000-0000-4000-8000-000000000002'),
  ('f0000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-0000000000a2', 'video', 'Robot demo (test)',
   'f0000000-0000-4000-8000-00000000000a/c0000000-0000-4000-8000-0000000000a2/robot-demo.mp4', 'video/mp4', 3400000, 1280, 720, 42.5,
   null, '{"recorded_with":"tablet"}', 'a0000000-0000-4000-8000-000000000001');

insert into public.notifications (family_id, recipient_user_id, child_id, type, title, body, data) values
  ('f0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000a1',
   'quiz_result', 'Aarav finished "Integers quick check"', 'Score: 2 of 3.',
   '{"quiz_attempt_id":"92200000-0000-4000-8000-000000000001"}'),
  ('f0000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000b1',
   'weekly_summary', 'Kabir''s week in review', 'Kabir studied for 20 minutes this week.', '{}');

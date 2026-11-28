-- =============================================================================
-- 1300 Video links
--
-- Admins attach explanation videos to a chapter (optionally one topic) by link
-- alone, several at a time; no transcript is needed. The tutor recommends the
-- videos linked to the chapters and topics a child's question is about.
-- (Uploading a transcript as a 'video' document stays optional: it also makes
-- what is said in the video searchable.)
--
-- Composite foreign keys keep each link inside its grade: the subject must
-- belong to the grade, the chapter to the subject, the topic to the chapter.
-- =============================================================================

create table academic.video_links (
  id uuid primary key default gen_random_uuid(),
  board_code text not null default 'CBSE',
  grade_id smallint not null,
  subject_id uuid not null,
  chapter_id uuid not null,
  topic_id uuid,
  title text not null check (char_length(title) between 2 and 200),
  url text not null check (url ~ '^https://' and char_length(url) <= 500),
  start_seconds integer check (start_seconds between 0 and 86400),
  description text check (char_length(description) <= 500),
  language text not null default 'en' check (language in ('en', 'hi')),
  source text check (char_length(source) <= 300),
  license text check (char_length(license) <= 300),
  position smallint not null default 0,
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint video_links_subject_fkey foreign key (subject_id, grade_id, board_code)
    references academic.subjects (id, grade_id, board_code) on delete cascade,
  constraint video_links_chapter_fkey foreign key (chapter_id, subject_id)
    references academic.chapters (id, subject_id) on delete cascade,
  constraint video_links_topic_fkey foreign key (topic_id, chapter_id)
    references academic.topics (id, chapter_id) on delete set null (topic_id)
);

-- The same video is linked once per chapter (it may still start at a different moment per topic).
create unique index video_links_unique_idx on academic.video_links (chapter_id, url, coalesce(topic_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where archived_at is null;
create index video_links_chapter_idx on academic.video_links (grade_id, chapter_id) where archived_at is null;
create index video_links_topic_idx on academic.video_links (topic_id) where archived_at is null;

create trigger set_updated_at before update on academic.video_links
  for each row execute function private.set_updated_at();

alter table academic.video_links enable row level security;

-- Signed-in users see active links (like published content); only admins manage them.
create policy "Signed-in users read active video links" on academic.video_links
  for select to authenticated using (archived_at is null or private.is_platform_admin());
create policy "Admins add video links" on academic.video_links
  for insert to authenticated with check (private.is_platform_admin());
create policy "Admins update video links" on academic.video_links
  for update to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
create policy "Admins delete video links" on academic.video_links
  for delete to authenticated using (private.is_platform_admin());

revoke all on academic.video_links from anon, authenticated;
grant select, insert, update, delete on academic.video_links to authenticated;
grant all on academic.video_links to service_role;

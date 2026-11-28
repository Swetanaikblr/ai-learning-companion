-- =============================================================================
-- 0700 Parent notifications and drawing / video metadata
-- =============================================================================

create type public.notification_type as enum (
  'quiz_result', 'test_submitted', 'test_graded', 'session_completed', 'session_missed',
  'progress_milestone', 'screen_time_limit', 'health_reminder_missed', 'weekly_summary', 'system'
);

create type public.media_kind as enum ('drawing', 'video', 'image', 'audio');

-- -----------------------------------------------------------------------------
-- Notifications addressed to a parent (one row per recipient)
-- -----------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  recipient_user_id uuid not null references auth.users (id) on delete cascade,
  child_id uuid,
  type public.notification_type not null,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  title text not null check (char_length(title) between 1 and 200),
  body text,
  -- deep-link target and extra context, e.g. {"quiz_attempt_id": "..."}
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (child_id, family_id) references public.child_profiles (id, family_id) on delete cascade
);

create index notifications_recipient_idx on public.notifications (recipient_user_id, created_at desc);
create index notifications_unread_idx on public.notifications (recipient_user_id) where read_at is null;

-- Recipients must be parents of the family.
create function private.check_notification_recipient()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.family_members m
    where m.family_id = new.family_id and m.user_id = new.recipient_user_id and m.role = 'parent'
  ) then
    raise exception 'notification recipient must be a parent in this family' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_notification_recipient before insert or update of recipient_user_id, family_id
  on public.notifications for each row execute function private.check_notification_recipient();

-- -----------------------------------------------------------------------------
-- Drawings, videos and other media: metadata here, bytes in Storage
-- (bucket `family-files`, path `<family_id>/<child_id>/<file>`).
-- -----------------------------------------------------------------------------
create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  child_id uuid,
  kind public.media_kind not null,
  title text,
  description text,
  storage_bucket text not null default 'family-files',
  storage_path text not null,
  mime_type text not null,
  size_bytes bigint check (size_bytes >= 0),
  width integer check (width > 0),
  height integer check (height > 0),
  duration_seconds numeric(10, 2) check (duration_seconds >= 0),
  thumbnail_path text,
  subject_id uuid references academic.subjects (id) on delete set null,
  topic_id uuid references academic.topics (id) on delete set null,
  conversation_id uuid references public.conversations (id) on delete set null,
  tags text[] not null default '{}',
  -- tool/app details, e.g. {"canvas": "sketchpad", "strokes": 214}
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (storage_bucket, storage_path),
  foreign key (child_id, family_id) references public.child_profiles (id, family_id) on delete cascade,
  constraint media_dimensions_for_visuals check (kind not in ('audio') or (width is null and height is null)),
  constraint media_duration_for_timed check (kind in ('video', 'audio') or duration_seconds is null)
);

create index media_assets_family_idx on public.media_assets (family_id, created_at desc);
create index media_assets_child_kind_idx on public.media_assets (child_id, kind);

alter table public.subjective_answers
  add constraint subjective_answers_attachment_fk
  foreign key (attachment_media_id) references public.media_assets (id) on delete set null;

create trigger set_updated_at before update on public.media_assets
  for each row execute function private.set_updated_at();

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.notifications enable row level security;
alter table public.media_assets enable row level security;

-- notifications: each parent sees and marks only their own; created by the server
create policy "Recipients read their notifications" on public.notifications
  for select to authenticated
  using (recipient_user_id = (select auth.uid()) and private.is_family_parent(family_id));
create policy "Recipients mark notifications read" on public.notifications
  for update to authenticated
  using (recipient_user_id = (select auth.uid()) and private.is_family_parent(family_id))
  with check (recipient_user_id = (select auth.uid()) and private.is_family_parent(family_id));
create policy "Recipients delete their notifications" on public.notifications
  for delete to authenticated
  using (recipient_user_id = (select auth.uid()));

-- media: parents see all family media; a child sees and adds their own
create policy "Parents and the owning child read media" on public.media_assets
  for select to authenticated
  using (private.is_family_parent(family_id) or (child_id is not null and private.is_child_self(child_id)));
create policy "Parents and the child add media" on public.media_assets
  for insert to authenticated
  with check (private.is_family_parent(family_id) or (child_id is not null and private.is_child_self(child_id)));
create policy "Parents and the owning child update media" on public.media_assets
  for update to authenticated
  using (private.is_family_parent(family_id) or (child_id is not null and private.is_child_self(child_id)))
  with check (private.is_family_parent(family_id) or (child_id is not null and private.is_child_self(child_id)));
create policy "Parents delete media" on public.media_assets
  for delete to authenticated using (private.is_family_parent(family_id));

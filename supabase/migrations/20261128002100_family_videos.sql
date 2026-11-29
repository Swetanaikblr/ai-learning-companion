-- =============================================================================
-- 2100 Family videos
--
-- Parents choose what their child watches:
--   * child_videos: YouTube videos a parent picked (by pasting a link or from a
--     topic search) and videos they uploaded from their own device. `visible`
--     is the tick box: only ticked videos appear on the child's Watch screen.
--   * child_hidden_video_links: class videos added by an admin that a parent
--     has unticked for this child (shown by default).
-- Uploads live in the private family-files bucket: <family>/<child>/videos/<file>.
-- =============================================================================

create table public.child_videos (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  child_id uuid not null,
  kind text not null check (kind in ('youtube', 'upload')),
  youtube_id text check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  storage_path text check (char_length(storage_path) <= 500),
  title text not null check (char_length(title) between 1 and 200),
  channel text check (char_length(channel) <= 200),
  thumbnail_url text check (thumbnail_url ~ '^https://' and char_length(thumbnail_url) <= 500),
  duration_seconds integer check (duration_seconds between 0 and 86400),
  mime_type text check (mime_type in ('video/mp4', 'video/webm', 'video/quicktime')),
  size_bytes bigint check (size_bytes between 0 and 104857600),
  visible boolean not null default true,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (child_id, family_id) references public.child_profiles (id, family_id) on delete cascade,
  constraint child_videos_kind_fields check (
    (kind = 'youtube' and youtube_id is not null and storage_path is null)
    or (kind = 'upload' and storage_path is not null and youtube_id is null)
  )
);

create unique index child_videos_youtube_idx on public.child_videos (child_id, youtube_id) where youtube_id is not null;
create index child_videos_child_idx on public.child_videos (child_id, created_at desc);

create trigger set_updated_at before update on public.child_videos
  for each row execute function private.set_updated_at();

create table public.child_hidden_video_links (
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  video_link_id uuid not null references academic.video_links (id) on delete cascade,
  family_id uuid not null references public.families (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (child_id, video_link_id),
  foreign key (child_id, family_id) references public.child_profiles (id, family_id) on delete cascade
);

alter table public.child_videos enable row level security;
alter table public.child_hidden_video_links enable row level security;

-- Parents manage their own children's videos; a child sees only ticked ones.
create policy "Parents read child videos; the child reads visible ones" on public.child_videos
  for select to authenticated
  using (private.is_family_parent(family_id) or (visible and private.is_child_self(child_id)));
create policy "Parents add child videos" on public.child_videos
  for insert to authenticated with check (private.is_family_parent(family_id));
create policy "Parents update child videos" on public.child_videos
  for update to authenticated using (private.is_family_parent(family_id)) with check (private.is_family_parent(family_id));
create policy "Parents delete child videos" on public.child_videos
  for delete to authenticated using (private.is_family_parent(family_id));

create policy "Parents manage hidden class videos" on public.child_hidden_video_links
  for all to authenticated using (private.is_family_parent(family_id)) with check (private.is_family_parent(family_id));

grant select, insert, update, delete on public.child_videos, public.child_hidden_video_links to authenticated;
grant all on public.child_videos, public.child_hidden_video_links to service_role;

-- iPhones record .mov (QuickTime) files: allow them in family storage too.
update storage.buckets
set allowed_mime_types = array_append(allowed_mime_types, 'video/quicktime')
where id = 'family-files' and not ('video/quicktime' = any (allowed_mime_types));

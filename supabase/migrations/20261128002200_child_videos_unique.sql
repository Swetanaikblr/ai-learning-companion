-- =============================================================================
-- 2200 child_videos: a plain unique constraint for (child, YouTube video)
--
-- The partial unique index from 2100 (where youtube_id is not null) can't be
-- used by INSERT ... ON CONFLICT (child_id, youtube_id), so adding videos the
-- parent ticked failed. A plain constraint works for that, and uploads (whose
-- youtube_id is null) still never clash because nulls are distinct.
-- =============================================================================

drop index if exists public.child_videos_youtube_idx;

alter table public.child_videos
  add constraint child_videos_child_youtube_key unique (child_id, youtube_id);

-- =============================================================================
-- 2600 Removing a child is a soft delete
--
-- A parent "removes" a child profile: it is switched off (is_active = false)
-- and stamped with deleted_at. Kids mode and the family pages hide it, but all
-- the child's data, files and history are kept, and the parent can restore it.
-- Parents can no longer hard-delete a profile through the API.
-- =============================================================================

alter table public.child_profiles add column deleted_at timestamptz;

create index child_profiles_removed_idx on public.child_profiles (family_id) where deleted_at is not null;

-- Removed (soft-deleted) profiles are never active.
alter table public.child_profiles
  add constraint child_profiles_removed_inactive check (deleted_at is null or is_active = false);

drop policy "Parents remove their children" on public.child_profiles;

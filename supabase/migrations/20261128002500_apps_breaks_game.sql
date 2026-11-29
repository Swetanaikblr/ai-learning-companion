-- =============================================================================
-- 2500 Apps & limits (parents)
--
-- * Break reminders in Kids mode: an exercise pop-up and a drink-water pop-up
--   (with a beep) every N minutes of use; null switches one off.
-- * disabled_apps: apps the parent has switched off (hidden and blocked).
-- * The game: play for game_minutes, then it locks for game_lock_minutes.
--   game_allowance keeps the running play time and the lock, server-side.
-- =============================================================================

alter table public.child_preferences
  add column exercise_reminder_minutes smallint default 30 check (exercise_reminder_minutes between 10 and 240),
  add column water_reminder_minutes smallint default 30 check (water_reminder_minutes between 10 and 240),
  add column reminder_sound boolean not null default true,
  add column disabled_apps text[] not null default '{}'
    check (disabled_apps <@ array['study', 'practice', 'quiz', 'tests', 'draw', 'watch', 'move', 'homework', 'game']::text[]),
  add column game_minutes smallint not null default 30 check (game_minutes between 5 and 180),
  add column game_lock_minutes smallint not null default 180 check (game_lock_minutes between 15 and 1440);

create table public.game_allowance (
  child_id uuid primary key references public.child_profiles (id) on delete cascade,
  played_seconds integer not null default 0 check (played_seconds >= 0),
  last_beat_at timestamptz,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create trigger set_updated_at before update on public.game_allowance
  for each row execute function private.set_updated_at();

alter table public.game_allowance enable row level security;
-- Kids mode writes through the server; parents read it and may unlock early.
create policy "Parents and the child read game time" on public.game_allowance
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents reset game time" on public.game_allowance
  for update to authenticated using (private.is_parent_of_child(child_id)) with check (private.is_parent_of_child(child_id));
grant select, update on public.game_allowance to authenticated;
grant all on public.game_allowance to service_role;

alter table public.app_usage drop constraint app_usage_module_check;
alter table public.app_usage add constraint app_usage_module_check
  check (module in ('home', 'chat', 'study', 'quiz', 'watch', 'move', 'test', 'draw', 'practice', 'game'));

-- =============================================================================
-- 0400 Daily timetable, actual activity tracking and health reminders
--
-- timetable_entries = the PLAN (recurring weekly slots)
-- activity_logs     = what ACTUALLY happened (optionally linked to a slot)
-- Comparing the two gives plan-vs-actual adherence.
-- =============================================================================

create type public.health_reminder_type as enum (
  'water', 'break', 'eye_rest', 'posture', 'stretch', 'sleep', 'meal', 'medicine', 'outdoor', 'custom'
);

create table public.timetable_entries (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  activity_type public.activity_type not null,
  subject_id uuid references academic.subjects (id) on delete set null,
  -- ISO day of week: 1 = Monday ... 7 = Sunday
  day_of_week smallint not null check (day_of_week between 1 and 7),
  start_time time not null,
  end_time time not null,
  location text,
  notes text,
  color text check (color ~ '^#[0-9a-fA-F]{6}$'),
  effective_from date,
  effective_to date,
  is_active boolean not null default true,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, child_id),
  constraint timetable_time_order check (end_time > start_time),
  constraint timetable_date_order check (effective_to is null or effective_from is null or effective_to >= effective_from)
);

create index timetable_child_day_idx on public.timetable_entries (child_id, day_of_week, start_time);

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  timetable_entry_id uuid,
  activity_type public.activity_type not null,
  title text,
  subject_id uuid references academic.subjects (id) on delete set null,
  topic_id uuid references academic.topics (id) on delete set null,
  started_at timestamptz not null,
  ended_at timestamptz,
  duration_minutes integer generated always as (
    case when ended_at is null then null
    else (extract(epoch from (ended_at - started_at)) / 60)::integer end
  ) stored,
  source text not null default 'manual' check (source in ('manual', 'app', 'timer', 'import')),
  mood smallint check (mood between 1 and 5),
  notes text,
  recorded_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint activity_time_order check (ended_at is null or ended_at >= started_at),
  -- the linked slot must belong to the same child
  foreign key (timetable_entry_id, child_id)
    references public.timetable_entries (id, child_id) on delete set null (timetable_entry_id)
);

create index activity_logs_child_started_idx on public.activity_logs (child_id, started_at desc);
create index activity_logs_timetable_idx on public.activity_logs (timetable_entry_id);

create table public.health_reminders (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  reminder_type public.health_reminder_type not null,
  title text not null check (char_length(title) between 1 and 120),
  message text,
  schedule_kind text not null check (schedule_kind in ('interval', 'fixed_times')),
  interval_minutes smallint check (interval_minutes between 5 and 720),
  times_of_day time[] not null default '{}',
  days_of_week smallint[] not null default '{1,2,3,4,5,6,7}'
    check (days_of_week <@ '{1,2,3,4,5,6,7}'::smallint[]),
  active_from time,
  active_until time,
  is_active boolean not null default true,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, child_id),
  constraint reminder_schedule_valid check (
    (schedule_kind = 'interval' and interval_minutes is not null)
    or (schedule_kind = 'fixed_times' and cardinality(times_of_day) > 0)
  )
);

create index health_reminders_child_idx on public.health_reminders (child_id) where is_active;

create table public.health_reminder_events (
  id uuid primary key default gen_random_uuid(),
  reminder_id uuid not null,
  child_id uuid not null,
  scheduled_for timestamptz not null,
  delivered_at timestamptz,
  acknowledged_at timestamptz,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'delivered', 'acknowledged', 'skipped', 'missed')),
  created_at timestamptz not null default now(),
  foreign key (reminder_id, child_id)
    references public.health_reminders (id, child_id) on delete cascade
);

create index health_reminder_events_child_idx on public.health_reminder_events (child_id, scheduled_for desc);

create trigger set_updated_at before update on public.timetable_entries
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.activity_logs
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.health_reminders
  for each row execute function private.set_updated_at();

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.timetable_entries enable row level security;
alter table public.activity_logs enable row level security;
alter table public.health_reminders enable row level security;
alter table public.health_reminder_events enable row level security;

-- timetable: child reads, parents manage
create policy "Parents and the child read the timetable" on public.timetable_entries
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents add timetable entries" on public.timetable_entries
  for insert to authenticated with check (private.is_parent_of_child(child_id));
create policy "Parents update timetable entries" on public.timetable_entries
  for update to authenticated
  using (private.is_parent_of_child(child_id)) with check (private.is_parent_of_child(child_id));
create policy "Parents delete timetable entries" on public.timetable_entries
  for delete to authenticated using (private.is_parent_of_child(child_id));

-- activity logs: child and parents record, only parents delete
create policy "Parents and the child read activity" on public.activity_logs
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents and the child record activity" on public.activity_logs
  for insert to authenticated with check (private.can_access_child(child_id));
create policy "Parents and the child update activity" on public.activity_logs
  for update to authenticated
  using (private.can_access_child(child_id)) with check (private.can_access_child(child_id));
create policy "Parents delete activity" on public.activity_logs
  for delete to authenticated using (private.is_parent_of_child(child_id));

-- health reminders: parents manage, child reads
create policy "Parents and the child read reminders" on public.health_reminders
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents add reminders" on public.health_reminders
  for insert to authenticated with check (private.is_parent_of_child(child_id));
create policy "Parents update reminders" on public.health_reminders
  for update to authenticated
  using (private.is_parent_of_child(child_id)) with check (private.is_parent_of_child(child_id));
create policy "Parents delete reminders" on public.health_reminders
  for delete to authenticated using (private.is_parent_of_child(child_id));

-- reminder events: created by the server/parents, acknowledged by the child
create policy "Parents and the child read reminder events" on public.health_reminder_events
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents create reminder events" on public.health_reminder_events
  for insert to authenticated with check (private.is_parent_of_child(child_id));
create policy "Parents and the child acknowledge reminder events" on public.health_reminder_events
  for update to authenticated
  using (private.can_access_child(child_id)) with check (private.can_access_child(child_id));

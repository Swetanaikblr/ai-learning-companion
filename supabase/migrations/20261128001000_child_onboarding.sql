-- =============================================================================
-- 1000 Child onboarding: board, chosen subjects, greeting and study
--      preferences, parent-controlled child PIN and trusted "Kids mode" devices
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Child profile additions
-- -----------------------------------------------------------------------------
alter table public.child_profiles
  add column board text not null default 'CBSE'
    check (board in ('CBSE', 'ICSE', 'STATE', 'IB', 'OTHER')),
  add column avatar_emoji text not null default '🦊' check (char_length(avatar_emoji) <= 8);

alter table public.child_preferences
  add column greeting_style text not null default 'cheerful'
    check (greeting_style in ('cheerful', 'calm', 'superhero', 'sporty', 'storyteller', 'funny')),
  add column preferred_study_time text not null default 'evening'
    check (preferred_study_time in ('morning', 'afternoon', 'evening', 'flexible')),
  add column daily_study_goal_minutes smallint not null default 60
    check (daily_study_goal_minutes between 10 and 600),
  add column study_reminders_enabled boolean not null default true,
  add column study_reminder_lead_minutes smallint not null default 10
    check (study_reminder_lead_minutes between 0 and 120),
  add column health_reminders_enabled boolean not null default true;

-- -----------------------------------------------------------------------------
-- Subjects a child studies (from the CBSE subjects of their grade)
-- -----------------------------------------------------------------------------
create table public.child_subjects (
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  subject_id uuid not null references academic.subjects (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (child_id, subject_id)
);

create index child_subjects_subject_idx on public.child_subjects (subject_id);

-- A chosen subject must belong to the child's grade.
create function private.check_child_subject_grade()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.child_profiles c
    join academic.subjects s on s.grade_id = c.grade_id
    where c.id = new.child_id and s.id = new.subject_id
  ) then
    raise exception 'subject does not belong to the child''s grade' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_child_subject_grade before insert or update on public.child_subjects
  for each row execute function private.check_child_subject_grade();

-- Changing grade drops subjects from the old grade.
create function private.prune_child_subjects_on_grade_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.child_subjects cs
  using academic.subjects s
  where cs.child_id = new.id and s.id = cs.subject_id and s.grade_id is distinct from new.grade_id;
  return new;
end;
$$;

create trigger prune_child_subjects_on_grade_change after update of grade_id on public.child_profiles
  for each row when (old.grade_id is distinct from new.grade_id)
  execute function private.prune_child_subjects_on_grade_change();

alter table public.child_subjects enable row level security;

create policy "Parents and the child read subjects" on public.child_subjects
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents add subjects" on public.child_subjects
  for insert to authenticated with check (private.is_parent_of_child(child_id));
create policy "Parents remove subjects" on public.child_subjects
  for delete to authenticated using (private.is_parent_of_child(child_id));

-- -----------------------------------------------------------------------------
-- Child PIN. Hashes are never readable through the API (no policies, no grants).
-- -----------------------------------------------------------------------------
create table public.child_pins (
  child_id uuid primary key references public.child_profiles (id) on delete cascade,
  pin_hash text not null,
  failed_attempts smallint not null default 0,
  locked_until timestamptz,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.child_pins enable row level security;
revoke all on public.child_pins from anon, authenticated;

create function public.set_child_pin(target_child_id uuid, new_pin text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_parent_of_child(target_child_id) then
    raise exception 'only a parent of this child can set the PIN' using errcode = '42501';
  end if;
  if new_pin is null or new_pin !~ '^[0-9]{4,6}$' then
    raise exception 'PIN must be 4 to 6 digits' using errcode = '22023';
  end if;
  if new_pin ~ '^(.)\1+$' or new_pin in ('1234', '12345', '123456', '4321', '54321', '654321') then
    raise exception 'PIN is too easy to guess' using errcode = '22023';
  end if;

  insert into public.child_pins (child_id, pin_hash, failed_attempts, locked_until, updated_by, updated_at)
  values (target_child_id, extensions.crypt(new_pin, extensions.gen_salt('bf', 10)), 0, null, (select auth.uid()), now())
  on conflict (child_id) do update
    set pin_hash = excluded.pin_hash, failed_attempts = 0, locked_until = null,
        updated_by = excluded.updated_by, updated_at = now();
end;
$$;

-- For the parent UI: which of my children have a PIN, and are any locked?
create function public.get_child_pin_status()
returns table (child_id uuid, has_pin boolean, locked_until timestamptz)
language sql stable security definer set search_path = ''
as $$
  select c.id, p.child_id is not null, p.locked_until
  from public.child_profiles c
  left join public.child_pins p on p.child_id = c.id
  where private.is_parent_of_child(c.id);
$$;

-- Server-only (service role). 5 wrong PINs lock the profile for 15 minutes.
create function public.verify_child_pin(target_child_id uuid, candidate_pin text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  rec public.child_pins;
begin
  select * into rec from public.child_pins where child_id = target_child_id for update;
  if not found then
    return 'no_pin';
  end if;
  if rec.locked_until is not null and rec.locked_until > now() then
    return 'locked';
  end if;
  if candidate_pin is not null and rec.pin_hash = extensions.crypt(candidate_pin, rec.pin_hash) then
    update public.child_pins set failed_attempts = 0, locked_until = null where child_id = target_child_id;
    return 'ok';
  end if;
  update public.child_pins
    set failed_attempts = case when rec.failed_attempts + 1 >= 5 then 0 else rec.failed_attempts + 1 end,
        locked_until = case when rec.failed_attempts + 1 >= 5 then now() + interval '15 minutes' else null end
    where child_id = target_child_id;
  return case when rec.failed_attempts + 1 >= 5 then 'locked' else 'invalid' end;
end;
$$;

revoke execute on function public.set_child_pin, public.get_child_pin_status, public.verify_child_pin from public, anon;
grant execute on function public.set_child_pin, public.get_child_pin_status to authenticated;
revoke execute on function public.verify_child_pin from authenticated;
grant execute on function public.verify_child_pin to service_role;

-- -----------------------------------------------------------------------------
-- Trusted devices for Kids mode. A parent opens Kids mode on a device; the
-- device keeps a random token (only its SHA-256 hash is stored) that lets the
-- family's children pick their profile and enter their PIN. Parents can revoke.
-- -----------------------------------------------------------------------------
create table public.child_access_devices (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  label text not null default 'Family device' check (char_length(label) between 1 and 60),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at timestamptz not null default now() + interval '90 days',
  revoked_at timestamptz
);

create index child_access_devices_family_idx on public.child_access_devices (family_id);

alter table public.child_access_devices enable row level security;

create policy "Parents read their family devices" on public.child_access_devices
  for select to authenticated using (private.is_family_parent(family_id));
create policy "Parents register family devices" on public.child_access_devices
  for insert to authenticated
  with check (private.is_family_parent(family_id) and created_by = (select auth.uid()));
create policy "Parents revoke family devices" on public.child_access_devices
  for update to authenticated
  using (private.is_family_parent(family_id)) with check (private.is_family_parent(family_id));
create policy "Parents delete family devices" on public.child_access_devices
  for delete to authenticated using (private.is_family_parent(family_id));

-- -----------------------------------------------------------------------------
-- Atomic child creation from the registration wizard. SECURITY INVOKER: every
-- insert below is checked by the caller's RLS policies.
-- -----------------------------------------------------------------------------
create function public.create_child_profile(target_family_id uuid, profile jsonb)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  new_child_id uuid;
  prefs jsonb := coalesce(profile -> 'preferences', '{}'::jsonb);
  item jsonb;
  day text;
begin
  insert into public.child_profiles (family_id, first_name, last_name, display_name, date_of_birth, grade_id, board, school_name, avatar_emoji)
  values (
    target_family_id,
    profile ->> 'first_name',
    nullif(profile ->> 'last_name', ''),
    nullif(profile ->> 'display_name', ''),
    nullif(profile ->> 'date_of_birth', '')::date,
    (profile ->> 'grade_id')::smallint,
    coalesce(profile ->> 'board', 'CBSE'),
    nullif(profile ->> 'school_name', ''),
    coalesce(nullif(profile ->> 'avatar_emoji', ''), '🦊')
  )
  returning id into new_child_id;

  update public.child_preferences set
    greeting_style = coalesce(prefs ->> 'greeting_style', greeting_style),
    learning_style = coalesce(prefs ->> 'learning_style', learning_style),
    tutor_tone = coalesce(prefs ->> 'tutor_tone', tutor_tone),
    difficulty_preference = coalesce(prefs ->> 'difficulty_preference', difficulty_preference),
    preferred_language = coalesce(prefs ->> 'preferred_language', preferred_language),
    preferred_study_time = coalesce(prefs ->> 'preferred_study_time', preferred_study_time),
    session_length_minutes = coalesce((prefs ->> 'session_length_minutes')::smallint, session_length_minutes),
    break_interval_minutes = coalesce((prefs ->> 'break_interval_minutes')::smallint, break_interval_minutes),
    daily_study_goal_minutes = coalesce((prefs ->> 'daily_study_goal_minutes')::smallint, daily_study_goal_minutes),
    study_reminders_enabled = coalesce((prefs ->> 'study_reminders_enabled')::boolean, study_reminders_enabled),
    study_reminder_lead_minutes = coalesce((prefs ->> 'study_reminder_lead_minutes')::smallint, study_reminder_lead_minutes),
    health_reminders_enabled = coalesce((prefs ->> 'health_reminders_enabled')::boolean, health_reminders_enabled)
  where child_id = new_child_id;

  insert into public.child_subjects (child_id, subject_id)
  select new_child_id, value::uuid from jsonb_array_elements_text(coalesce(profile -> 'subject_ids', '[]'));

  insert into public.child_interests (child_id, interest, category)
  select new_child_id, trim(i ->> 'interest'), coalesce(i ->> 'category', 'hobby')
  from jsonb_array_elements(coalesce(profile -> 'interests', '[]')) i
  on conflict do nothing;

  for item in select * from jsonb_array_elements(coalesce(profile -> 'timetable', '[]')) loop
    for day in select * from jsonb_array_elements_text(item -> 'days') loop
      insert into public.timetable_entries (child_id, title, activity_type, subject_id, day_of_week, start_time, end_time)
      values (
        new_child_id,
        item ->> 'title',
        (item ->> 'activity_type')::public.activity_type,
        nullif(item ->> 'subject_id', '')::uuid,
        day::smallint,
        (item ->> 'start_time')::time,
        (item ->> 'end_time')::time
      );
    end loop;
  end loop;

  if coalesce((prefs ->> 'health_reminders_enabled')::boolean, true) then
    insert into public.health_reminders (child_id, reminder_type, title, message, schedule_kind, interval_minutes) values
      (new_child_id, 'eye_rest', 'Rest your eyes', 'Look at something far away for 20 seconds.', 'interval', 20),
      (new_child_id, 'water', 'Drink some water', 'Time for a sip of water!', 'interval', 60),
      (new_child_id, 'stretch', 'Stretch break', 'Stand up and stretch for a minute.', 'interval', 45);
  end if;

  if nullif(profile ->> 'pin', '') is not null then
    perform public.set_child_pin(new_child_id, profile ->> 'pin');
  end if;

  return new_child_id;
end;
$$;

revoke execute on function public.create_child_profile from public, anon;
grant execute on function public.create_child_profile to authenticated;

grant select, insert, delete on public.child_subjects to authenticated;
grant select, insert, update, delete on public.child_access_devices to authenticated;
grant all on public.child_subjects, public.child_pins, public.child_access_devices to service_role;
revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;

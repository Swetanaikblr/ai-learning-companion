-- =============================================================================
-- 0300 Families, parent accounts, child profiles and role management
--
-- Model:
--   auth.users 1-1 profiles            (every login: parent or child account)
--   families   1-n family_members      (who belongs to a family, with a role)
--   families   1-n child_profiles      (a child may or may not have a login)
--   child_profiles 1-1 child_preferences, 1-n child_interests
--
-- Role management: a user's rights come from family_members.role, never from
-- anything the user can edit. `profiles.account_type` comes from app_metadata
-- (set by trusted server code), not from user-editable user_metadata.
-- =============================================================================

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  account_type public.account_type not null default 'parent',
  full_name text,
  avatar_url text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  timezone text not null default 'Asia/Kolkata',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.child_profiles (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  -- Optional login for the child. Set only by trusted server code.
  user_id uuid unique references auth.users (id) on delete set null,
  first_name text not null check (char_length(first_name) between 1 and 80),
  last_name text,
  display_name text,
  date_of_birth date,
  grade_id smallint references academic.grades (id) on delete set null,
  school_name text,
  avatar_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.family_members (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.family_role not null,
  child_id uuid references public.child_profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (family_id, user_id),
  constraint child_role_has_child check ((role = 'child') = (child_id is not null))
);

create table public.child_preferences (
  child_id uuid primary key references public.child_profiles (id) on delete cascade,
  preferred_language text not null default 'en',
  learning_style text not null default 'mixed'
    check (learning_style in ('visual', 'auditory', 'reading_writing', 'kinesthetic', 'mixed')),
  tutor_tone text not null default 'encouraging'
    check (tutor_tone in ('encouraging', 'neutral', 'playful', 'concise')),
  difficulty_preference text not null default 'balanced'
    check (difficulty_preference in ('easy', 'balanced', 'challenging')),
  session_length_minutes smallint not null default 30 check (session_length_minutes between 5 and 180),
  break_interval_minutes smallint not null default 25 check (break_interval_minutes between 5 and 120),
  daily_screen_time_limit_minutes smallint check (daily_screen_time_limit_minutes between 0 and 1440),
  quiet_hours_start time,
  quiet_hours_end time,
  parent_alerts jsonb not null default '{"low_quiz_score": true, "missed_session": true, "weekly_summary": true}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.child_interests (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  interest text not null check (char_length(interest) between 1 and 80),
  category text not null default 'other'
    check (category in ('hobby', 'subject', 'career', 'sport', 'art', 'music', 'reading', 'technology', 'other')),
  level smallint check (level between 1 and 5),
  created_at timestamptz not null default now()
);

create index family_members_user_idx on public.family_members (user_id);
create index family_members_family_idx on public.family_members (family_id);
create index child_profiles_family_idx on public.child_profiles (family_id);
create unique index child_interests_unique_idx on public.child_interests (child_id, lower(interest));

create trigger set_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.families
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.child_profiles
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.child_preferences
  for each row execute function private.set_updated_at();

-- =============================================================================
-- Security helper functions (SECURITY DEFINER so policies can check membership
-- without recursive RLS; kept in the unexposed `private` schema).
-- =============================================================================
create function private.is_family_member(target_family_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.family_members m
    where m.family_id = target_family_id and m.user_id = (select auth.uid())
  );
$$;

create function private.is_family_parent(target_family_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.family_members m
    where m.family_id = target_family_id and m.user_id = (select auth.uid()) and m.role = 'parent'
  );
$$;

create function private.is_parent_of_child(target_child_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.child_profiles c
    join public.family_members m on m.family_id = c.family_id
    where c.id = target_child_id and m.user_id = (select auth.uid()) and m.role = 'parent'
  );
$$;

create function private.is_child_self(target_child_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.child_profiles c
    where c.id = target_child_id and c.user_id = (select auth.uid()) and c.is_active
  );
$$;

create function private.can_access_child(target_child_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_parent_of_child(target_child_id) or private.is_child_self(target_child_id);
$$;

create function private.shares_family_with(target_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.family_members mine
    join public.family_members theirs on theirs.family_id = mine.family_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = target_user_id
  );
$$;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;

-- =============================================================================
-- Triggers
-- =============================================================================

-- New auth user -> profile. account_type is read from app_metadata, which only
-- the service role can set; self sign-ups therefore default to 'parent'.
create function private.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, account_type, full_name)
  values (
    new.id,
    case when new.raw_app_meta_data ->> 'account_type' = 'child'
      then 'child'::public.account_type else 'parent'::public.account_type end,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1))
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Users may edit their own name/avatar but never their account type.
create function private.protect_profile_fields()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if not private.is_service_role() and new.account_type is distinct from old.account_type then
    raise exception 'account_type can only be changed by the server' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger protect_profile_fields before update on public.profiles
  for each row execute function private.protect_profile_fields();

-- Only trusted server code may attach a login to a child or move a child
-- between families; parents edit everything else.
create function private.protect_child_profile_fields()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if private.is_service_role() then
    return new;
  end if;
  if tg_op = 'INSERT' and new.user_id is not null then
    raise exception 'child logins can only be linked by the server' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.user_id is distinct from old.user_id or new.family_id <> old.family_id) then
    raise exception 'user_id and family_id can only be changed by the server' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger protect_child_profile_fields before insert or update on public.child_profiles
  for each row execute function private.protect_child_profile_fields();

-- Keep family_members in sync with child logins, and give every child
-- default preferences.
create function private.sync_child_membership()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.child_preferences (child_id) values (new.id) on conflict do nothing;
  end if;

  if tg_op = 'UPDATE' and old.user_id is not null and old.user_id is distinct from new.user_id then
    delete from public.family_members where child_id = new.id and user_id = old.user_id;
  end if;

  if new.user_id is not null then
    insert into public.family_members (family_id, user_id, role, child_id)
    values (new.family_id, new.user_id, 'child', new.id)
    on conflict (family_id, user_id) do update set role = 'child', child_id = excluded.child_id;
  end if;
  return new;
end;
$$;

create trigger sync_child_membership after insert or update of user_id on public.child_profiles
  for each row execute function private.sync_child_membership();

-- =============================================================================
-- RPC: a parent account creates a family and becomes its first parent.
-- =============================================================================
create function public.create_family(family_name text, family_timezone text default 'Asia/Kolkata')
returns public.families
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  new_family public.families;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = uid and p.account_type = 'parent') then
    raise exception 'only parent accounts can create a family' using errcode = '42501';
  end if;

  insert into public.families (name, timezone, created_by)
  values (family_name, family_timezone, uid)
  returning * into new_family;

  insert into public.family_members (family_id, user_id, role)
  values (new_family.id, uid, 'parent');

  return new_family;
end;
$$;

revoke execute on function public.create_family from public, anon;
grant execute on function public.create_family to authenticated;

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.profiles enable row level security;
alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.child_profiles enable row level security;
alter table public.child_preferences enable row level security;
alter table public.child_interests enable row level security;

-- profiles
create policy "Read own profile and family members' profiles" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or private.shares_family_with(id));
create policy "Update own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- families (created via create_family RPC; deletion is server-only)
create policy "Members read their family" on public.families
  for select to authenticated using (private.is_family_member(id));
create policy "Parents update their family" on public.families
  for update to authenticated
  using (private.is_family_parent(id)) with check (private.is_family_parent(id));

-- family_members (managed by RPCs, triggers and the server only)
create policy "Members read their family's membership" on public.family_members
  for select to authenticated using (private.is_family_member(family_id));

-- child_profiles
-- Checks columns of the row itself (not a lookup by id) so that
-- INSERT ... RETURNING can read back a child created in the same statement.
create policy "Parents and the child read the child profile" on public.child_profiles
  for select to authenticated
  using (private.is_family_parent(family_id) or (user_id = (select auth.uid()) and is_active));
create policy "Parents add children to their family" on public.child_profiles
  for insert to authenticated with check (private.is_family_parent(family_id));
create policy "Parents update their children" on public.child_profiles
  for update to authenticated
  using (private.is_family_parent(family_id)) with check (private.is_family_parent(family_id));
create policy "Parents remove their children" on public.child_profiles
  for delete to authenticated using (private.is_family_parent(family_id));

-- child_preferences (row created automatically with each child)
create policy "Parents and the child read preferences" on public.child_preferences
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents update preferences" on public.child_preferences
  for update to authenticated
  using (private.is_parent_of_child(child_id)) with check (private.is_parent_of_child(child_id));

-- child_interests (children may manage their own interests)
create policy "Parents and the child read interests" on public.child_interests
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents and the child add interests" on public.child_interests
  for insert to authenticated with check (private.can_access_child(child_id));
create policy "Parents and the child update interests" on public.child_interests
  for update to authenticated
  using (private.can_access_child(child_id)) with check (private.can_access_child(child_id));
create policy "Parents and the child remove interests" on public.child_interests
  for delete to authenticated using (private.can_access_child(child_id));

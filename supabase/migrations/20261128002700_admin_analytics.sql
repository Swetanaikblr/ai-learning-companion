-- =============================================================================
-- 2700 Admin analytics (usage only, never content)
--
-- parent_usage: time a parent spends in each section of the parent app
--   (dashboard, tests, materials, ...). Like app_usage for children: one row
--   per visit, topped up by a heartbeat while the page is on screen.
-- kid_sign_ins: one row per successful Kids-mode PIN sign-in.
--
-- Neither stores what anyone typed, asked or uploaded. Both are written by the
-- server and read only by the server for platform admins (no user policies).
-- =============================================================================

create table public.parent_usage (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  family_id uuid references public.families (id) on delete set null,
  section text not null check (section in ('family', 'child_profile', 'progress', 'tests', 'videos', 'materials', 'apps', 'help', 'settings', 'add_child', 'onboarding', 'other')),
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  active_seconds integer not null default 0 check (active_seconds between 0 and 86400)
);
create index parent_usage_user_idx on public.parent_usage (user_id, started_at desc);
create index parent_usage_started_idx on public.parent_usage (started_at desc);

create table public.kid_sign_ins (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  family_id uuid not null references public.families (id) on delete cascade,
  device_id uuid references public.child_access_devices (id) on delete set null,
  created_at timestamptz not null default now()
);
create index kid_sign_ins_child_idx on public.kid_sign_ins (child_id, created_at desc);
create index kid_sign_ins_created_idx on public.kid_sign_ins (created_at desc);

alter table public.parent_usage enable row level security;
alter table public.kid_sign_ins enable row level security;
revoke all on public.parent_usage, public.kid_sign_ins from anon, authenticated;
grant all on public.parent_usage, public.kid_sign_ins to service_role;

-- A signed-in parent adds up to a minute of time to their own visit row.
create function public.record_parent_usage(p_id uuid, p_section text, p_seconds integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  fam uuid;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select m.family_id into fam from public.family_members m where m.user_id = uid and m.role = 'parent' limit 1;
  insert into public.parent_usage (id, user_id, family_id, section, active_seconds)
  values (p_id, uid, fam, p_section, least(greatest(p_seconds, 0), 60))
  on conflict (id) do update
    set active_seconds = least(public.parent_usage.active_seconds + least(greatest(p_seconds, 0), 60), 86400),
        last_seen_at = now()
    where public.parent_usage.user_id = uid;
end;
$$;

revoke execute on function public.record_parent_usage from public, anon;
grant execute on function public.record_parent_usage to authenticated, service_role;

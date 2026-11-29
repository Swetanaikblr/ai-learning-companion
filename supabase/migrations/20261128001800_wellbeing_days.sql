-- =============================================================================
-- 1800 Water, breaks and exercise
--
-- One row per child per day (in the family's timezone): how many glasses of
-- water the child says they have drunk so far, how many water breaks the study
-- session gave them, and how many Move routines they finished. (Minutes spent
-- exercising come from app_usage, module 'move', detail mode 'exercise'.)
-- Shown on the parent dashboard.
-- =============================================================================

create table public.wellbeing_days (
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  day date not null,
  water_glasses smallint not null default 0 check (water_glasses between 0 and 20),
  water_breaks smallint not null default 0 check (water_breaks between 0 and 100),
  exercise_routines smallint not null default 0 check (exercise_routines between 0 and 100),
  updated_at timestamptz not null default now(),
  primary key (child_id, day)
);

alter table public.wellbeing_days enable row level security;

create policy "Parents and the child read water and breaks" on public.wellbeing_days
  for select to authenticated using (private.can_access_child(child_id));

revoke all on public.wellbeing_days from anon, authenticated;
grant select on public.wellbeing_days to authenticated;
grant all on public.wellbeing_days to service_role;

create trigger set_updated_at before update on public.wellbeing_days
  for each row execute function private.set_updated_at();

-- Records today's water (the child's running total), one more water break, and/or one more finished Move routine.
create function public.record_wellbeing(
  p_child_id uuid,
  p_day date,
  p_glasses smallint default null,
  p_add_break boolean default false,
  p_add_routine boolean default false
)
returns public.wellbeing_days
language sql
security definer
set search_path = ''
as $$
  insert into public.wellbeing_days (child_id, day, water_glasses, water_breaks, exercise_routines)
  values (p_child_id, p_day, coalesce(p_glasses, 0), case when p_add_break then 1 else 0 end, case when p_add_routine then 1 else 0 end)
  on conflict (child_id, day) do update
    set water_glasses = coalesce(p_glasses, public.wellbeing_days.water_glasses),
        water_breaks = least(public.wellbeing_days.water_breaks + case when p_add_break then 1 else 0 end, 100),
        exercise_routines = least(public.wellbeing_days.exercise_routines + case when p_add_routine then 1 else 0 end, 100)
  returning *;
$$;

revoke execute on function public.record_wellbeing from public, anon, authenticated;
grant execute on function public.record_wellbeing to service_role;

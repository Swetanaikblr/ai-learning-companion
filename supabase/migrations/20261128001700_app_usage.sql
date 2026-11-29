-- =============================================================================
-- 1700 App usage
--
-- How long a child spends in each Kids-mode module, for the parent dashboard.
-- One row per visit to a module page (the browser picks the id); the server adds
-- the seconds the page was actually on screen, in small steps, so a forgotten
-- open tab doesn't count. `detail` carries what was open (e.g. the chapter and
-- the pages studied).
-- =============================================================================

create table public.app_usage (
  id uuid primary key,
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  module text not null check (module in ('home', 'chat', 'study', 'quiz', 'watch', 'move', 'test', 'draw')),
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  active_seconds integer not null default 0 check (active_seconds between 0 and 86400)
);

create index app_usage_child_started_idx on public.app_usage (child_id, started_at desc);

alter table public.app_usage enable row level security;

-- Parents (and the child's own login, if they have one) can read; only the server writes.
create policy "Parents and the child read app usage" on public.app_usage
  for select to authenticated using (private.can_access_child(child_id));

revoke all on public.app_usage from anon, authenticated;
grant select on public.app_usage to authenticated;
grant all on public.app_usage to service_role;

-- Adds on-screen time to a visit (creating it on first use). Called by the
-- server for a verified Kids-mode child; each call adds at most 60 seconds.
create function public.record_app_usage(
  p_id uuid,
  p_child_id uuid,
  p_module text,
  p_seconds integer,
  p_detail jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.app_usage (id, child_id, module, detail, active_seconds)
  values (p_id, p_child_id, p_module, coalesce(p_detail, '{}'::jsonb), least(greatest(p_seconds, 0), 60))
  on conflict (id) do update
    set active_seconds = least(public.app_usage.active_seconds + least(greatest(p_seconds, 0), 60), 86400),
        last_seen_at = now(),
        -- keep every page seen during the visit, and the latest of everything else
        detail = (public.app_usage.detail || coalesce(p_detail, '{}'::jsonb)) || jsonb_build_object(
          'pages',
          (select coalesce(jsonb_agg(distinct p order by p), '[]'::jsonb)
           from jsonb_array_elements(coalesce(public.app_usage.detail -> 'pages', '[]'::jsonb) || coalesce(p_detail -> 'pages', '[]'::jsonb)) p)
        )
    where public.app_usage.child_id = p_child_id;
end;
$$;

revoke execute on function public.record_app_usage from public, anon, authenticated;
grant execute on function public.record_app_usage to service_role;

-- =============================================================================
-- 0100 Foundation: extensions, schemas, shared enums and utility functions
-- =============================================================================

-- pgvector for semantic search; pgcrypto for hashing in local seed data.
create extension if not exists vector with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- `academic`: shared CBSE content repository (read-only for app users).
-- `private` : security helper functions. Never exposed through the Data API.
create schema if not exists academic;
create schema if not exists private;

revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

grant usage on schema academic to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Shared enums
-- -----------------------------------------------------------------------------
create type public.account_type as enum ('parent', 'child');
create type public.family_role as enum ('parent', 'child');

create type public.activity_type as enum (
  'school', 'self_study', 'tuition', 'homework', 'revision', 'test',
  'reading', 'sport', 'play', 'hobby', 'meal', 'rest', 'sleep', 'screen_time', 'other'
);

create type public.document_type as enum (
  'textbook', 'notes', 'worksheet', 'homework', 'question_paper', 'syllabus', 'reference', 'other'
);

create type public.processing_status as enum ('pending', 'processing', 'ready', 'failed');

-- -----------------------------------------------------------------------------
-- Utility: keep updated_at current
-- -----------------------------------------------------------------------------
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- True for trusted callers: API requests made with the service role, or direct
-- database sessions (migrations, seed, SQL editor) that have not switched role.
--
-- Uses the `role` setting rather than current_user: inside SECURITY DEFINER
-- functions current_user is the function owner (postgres), which would make
-- every caller look trusted.
create function private.is_service_role()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role'
      or coalesce(current_setting('role', true), 'none') = 'service_role'
      or (coalesce(current_setting('role', true), 'none') = 'none'
          and session_user in ('postgres', 'supabase_admin'));
$$;

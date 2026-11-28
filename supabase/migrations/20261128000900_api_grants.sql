-- =============================================================================
-- 0900 API privileges (defence in depth on top of RLS)
--
-- `anon` (signed-out visitors) gets nothing on family data.
-- `authenticated` gets table privileges, and RLS decides which rows.
-- `service_role` (server only, never shipped to the browser) bypasses RLS.
-- =============================================================================

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from anon;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;

-- Functions created after 0300 also need explicit private-schema grants.
revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;

-- Future tables in `public` start with no anon access either.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from anon;

-- =============================================================================
-- 0800 Storage buckets and policies
--
-- family-files     private. Path: <family_id>/<child_id or "family">/<file>
--                  Parents: whole family folder. Child: own sub-folder only.
-- academic-content private. Read by signed-in users; written by the server only.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('family-files', 'family-files', false, 104857600, array[
    'image/png', 'image/jpeg', 'image/webp', 'image/svg+xml',
    'video/mp4', 'video/webm', 'audio/mpeg', 'audio/webm',
    'application/pdf', 'text/plain', 'text/markdown',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]),
  ('academic-content', 'academic-content', false, 104857600, array['application/pdf', 'text/plain', 'text/markdown'])
on conflict (id) do nothing;

-- Safe uuid parse for path segments (returns null instead of raising).
create function private.try_uuid(value text)
returns uuid
language plpgsql immutable set search_path = ''
as $$
begin
  return value::uuid;
exception when others then
  return null;
end;
$$;

-- Can the current user read/write this object path in `family-files`?
create function private.can_access_family_path(object_name text, require_parent boolean default false)
returns boolean
language sql stable security definer set search_path = ''
as $$
  with parts as (
    select
      private.try_uuid((storage.foldername(object_name))[1]) as family_id,
      private.try_uuid((storage.foldername(object_name))[2]) as child_id
  )
  select coalesce(
    (select private.is_family_parent(p.family_id)
         or (not require_parent and p.child_id is not null and exists (
               select 1 from public.child_profiles c
               where c.id = p.child_id and c.family_id = p.family_id and private.is_child_self(c.id)))
     from parts p),
    false
  );
$$;

revoke all on function private.try_uuid, private.can_access_family_path from public, anon;
grant execute on function private.try_uuid, private.can_access_family_path to authenticated, service_role;

create policy "Family members read their family files" on storage.objects
  for select to authenticated
  using (bucket_id = 'family-files' and private.can_access_family_path(name));

create policy "Family members upload to their family folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'family-files' and private.can_access_family_path(name));

create policy "Family members update their family files" on storage.objects
  for update to authenticated
  using (bucket_id = 'family-files' and private.can_access_family_path(name))
  with check (bucket_id = 'family-files' and private.can_access_family_path(name));

create policy "Parents delete family files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'family-files' and private.can_access_family_path(name, true));

create policy "Signed-in users read academic content files" on storage.objects
  for select to authenticated
  using (bucket_id = 'academic-content');

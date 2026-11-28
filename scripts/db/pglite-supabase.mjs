// In-process Postgres (PGlite + pgvector) with a minimal stand-in for the parts
// of Supabase the migrations rely on: the anon/authenticated/service_role roles,
// auth.users/auth.uid(), and storage.buckets/objects. Used by the migration
// tests and type generator so they run anywhere, without Docker.
//
// This is a test double, not Supabase. Final verification belongs on a real
// Supabase stack (`npx supabase start` + `npx supabase db reset`).

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { vector } from "@electric-sql/pglite-pgvector";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const migrationsDir = path.join(root, "supabase", "migrations");
export const seedFile = path.join(root, "supabase", "seed.sql");

const SUPABASE_SHIM = /* sql */ `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;

  create schema extensions;
  grant usage on schema extensions to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;

  -- Supabase grants everything in public to the API roles by default.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (
    instance_id uuid, id uuid primary key, aud text, role text, email text unique,
    encrypted_password text, email_confirmed_at timestamptz,
    raw_app_meta_data jsonb default '{}'::jsonb, raw_user_meta_data jsonb default '{}'::jsonb,
    created_at timestamptz default now(), updated_at timestamptz default now(),
    confirmation_token text, email_change text, email_change_token_new text, recovery_token text
  );
  create table auth.identities (
    id uuid primary key, user_id uuid references auth.users (id) on delete cascade, provider_id text,
    identity_data jsonb, provider text, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(coalesce(
      current_setting('request.jwt.claim.sub', true),
      current_setting('request.jwt.claims', true)::jsonb ->> 'sub'
    ), '')::uuid
  $$;
  create function auth.role() returns text language sql stable as $$
    select current_setting('request.jwt.claims', true)::jsonb ->> 'role'
  $$;
  grant execute on all functions in schema auth to anon, authenticated, service_role;

  create schema storage;
  grant usage on schema storage to anon, authenticated, service_role;
  create table storage.buckets (
    id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now()
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
    name text not null, owner uuid default auth.uid(), created_at timestamptz default now(),
    unique (bucket_id, name)
  );
  alter table storage.objects enable row level security;
  grant all on storage.objects to authenticated, service_role;
  grant select on storage.buckets to authenticated, service_role;
  create function storage.foldername(name text) returns text[] language plpgsql immutable as $$
  declare parts text[];
  begin
    select string_to_array(name, '/') into parts;
    return parts[1:array_length(parts, 1) - 1];
  end $$;
  grant execute on function storage.foldername to anon, authenticated, service_role;
`;

export async function listMigrations() {
  return (await readdir(migrationsDir)).filter((f) => f.endsWith(".sql")).sort();
}

/** Creates a fresh database with all migrations (and optionally the seed) applied. */
export async function createDatabase({ seed = true, log = () => {} } = {}) {
  const db = new PGlite({ extensions: { vector, pgcrypto } });
  await db.exec(SUPABASE_SHIM);

  for (const file of await listMigrations()) {
    const sql = await readFile(path.join(migrationsDir, file), "utf8");
    try {
      await db.exec(sql);
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${error.message}`);
    }
    log(`applied ${file}`);
  }

  if (seed) {
    try {
      await db.exec(await readFile(seedFile, "utf8"));
    } catch (error) {
      throw new Error(`seed.sql failed: ${error.message}`);
    }
    log("applied seed.sql");
  }
  return db;
}

/**
 * Runs `fn` as a Supabase API request: role `authenticated` with the given user
 * id in the JWT, `anon` when userId is null, or `service_role`.
 */
export async function asUser(db, userId, fn, { role } = {}) {
  const dbRole = role ?? (userId ? "authenticated" : "anon");
  const claims = JSON.stringify(userId ? { sub: userId, role: dbRole } : { role: dbRole });
  await db.query("select set_config('request.jwt.claims', $1, false)", [claims]);
  await db.exec(`set role ${dbRole}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claims', '', false)");
  }
}

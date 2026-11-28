import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getClientEnv } from "@/lib/env/client";
import { requireServerEnv } from "@/lib/env/server";
import type { Database } from "@/types/database";

/**
 * Privileged Supabase client using the secret key. It BYPASSES Row Level Security.
 * Use only in trusted server code (background jobs, ingestion, webhooks), and
 * always scope queries to the user yourself.
 */
export function createAdminClient() {
  const env = getClientEnv();
  return createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, requireServerEnv("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/types/database";

export interface ParentContext {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  email: string | undefined;
  fullName: string | null;
  family: Tables<"families">;
}

/** The signed-in user id, or null. Validates the JWT (not just the cookie). */
export async function getUserId(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims.sub ?? null;
}

/**
 * Requires a signed-in parent with a family. Redirects to /login when signed out
 * and to /onboarding when the parent has not created a family yet.
 * Authorization for each row is still enforced by RLS.
 */
export async function requireParent(): Promise<ParentContext> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect("/login");

  const [{ data: profile }, { data: membership }] = await Promise.all([
    supabase.from("profiles").select("account_type, full_name").eq("id", claims.sub).maybeSingle(),
    supabase
      .from("family_members")
      .select("families(*)")
      .eq("user_id", claims.sub)
      .eq("role", "parent")
      .order("created_at")
      .limit(1)
      .maybeSingle(),
  ]);

  if (profile?.account_type !== "parent") redirect("/login?error=not_parent");
  if (!membership?.families) redirect("/onboarding");

  return {
    supabase,
    userId: claims.sub,
    email: typeof claims.email === "string" ? claims.email : undefined,
    fullName: profile.full_name,
    family: membership.families,
  };
}

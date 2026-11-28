import "server-only";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export interface AdminContext {
  userId: string;
  email: string | undefined;
}

/** True when the signed-in user is a platform administrator (checked in the database, not the JWT). */
export async function isPlatformAdmin(): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;
  if (!userId) return false;
  const { data: row } = await supabase.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle();
  return Boolean(row);
}

/**
 * Requires a signed-in platform administrator. Signed-out users go to /login;
 * everyone else gets a 404 so the admin area is not advertised.
 * Use in every admin page AND every admin server action.
 */
export async function requireAdmin(next = "/admin/content"): Promise<AdminContext> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect(`/login?next=${encodeURIComponent(next)}`);

  const { data: row, error } = await supabase.from("platform_admins").select("user_id").eq("user_id", claims.sub).maybeSingle();
  if (error || !row) notFound();

  return { userId: claims.sub, email: typeof claims.email === "string" ? claims.email : undefined };
}

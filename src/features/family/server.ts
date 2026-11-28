import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/types/database";

export type Family = Tables<"families">;
export type ChildProfile = Tables<"child_profiles">;
export type Profile = Tables<"profiles">;

export interface FamilyContext {
  userId: string;
  profile: Profile | null;
  /** Families the user belongs to, with the user's role in each. */
  memberships: { family: Family; role: "parent" | "child" }[];
  /** Children the user may see: all children for a parent, only themselves for a child. */
  children: ChildProfile[];
}

/**
 * The signed-in user and their family data, or null when signed out.
 * All queries run as the user, so Row Level Security limits them to their own family.
 * Cached per request.
 */
export const getFamilyContext = cache(async (): Promise<FamilyContext | null> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return null;

  const [profile, memberships, children] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase.from("family_members").select("role, families(*)").eq("user_id", userId),
    supabase.from("child_profiles").select("*").eq("is_active", true).order("first_name"),
  ]);

  for (const result of [profile, memberships, children]) {
    if (result.error) throw new Error(`Failed to load family data: ${result.error.message}`);
  }

  return {
    userId,
    profile: profile.data,
    memberships: (memberships.data ?? [])
      .filter((m) => m.families)
      .map((m) => ({ family: m.families as Family, role: m.role })),
    children: children.data ?? [],
  };
});

/** Creates a family with the current (parent) user as its first parent. */
export async function createFamily(name: string, timezone = "Asia/Kolkata"): Promise<Family> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_family", { family_name: name, family_timezone: timezone });
  if (error) throw new Error(`Could not create family: ${error.message}`);
  return data;
}

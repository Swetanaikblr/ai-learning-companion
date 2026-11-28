import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Creates a login for an existing child profile. Server-only: uses the secret key.
 *
 * Call this only after verifying that the signed-in user is a parent of the
 * child's family (e.g. by reading the child through the user-scoped client
 * first: RLS returns nothing if they are not).
 *
 * `account_type: "child"` is stored in app_metadata, which users cannot edit,
 * so the database trigger creates a child (not parent) profile.
 */
export async function createChildLogin(params: { childId: string; email: string; password: string }) {
  const admin = createAdminClient();

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: params.email,
    password: params.password,
    email_confirm: true,
    app_metadata: { account_type: "child" },
  });
  if (createError || !created.user) {
    throw new Error(`Could not create child login: ${createError?.message ?? "unknown error"}`);
  }

  const { error: linkError } = await admin
    .from("child_profiles")
    .update({ user_id: created.user.id })
    .eq("id", params.childId);

  if (linkError) {
    await admin.auth.admin.deleteUser(created.user.id);
    throw new Error(`Could not link child login: ${linkError.message}`);
  }

  return created.user.id;
}

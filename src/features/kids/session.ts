import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { CHILD_SESSION_COOKIE, KIDS_DEVICE_COOKIE, type ChildSessionPayload } from "@/lib/auth/kids-cookies";
import { sha256Hex, verifyToken } from "@/lib/auth/signed-token";
import { getServerEnv, requireServerEnv } from "@/lib/env/server";
import { createAdminClient } from "@/lib/supabase/admin";

/*
 * Kids mode runs WITHOUT a Supabase user session (children never hold the
 * parent's credentials). Access is authorised here instead:
 *   1. a trusted-device cookie whose SHA-256 hash matches an active row in
 *      child_access_devices (created by a signed-in parent), and
 *   2. for child pages, an HMAC-signed child session issued after a correct PIN.
 * Every query below is explicitly scoped to that family / child, because the
 * admin client bypasses RLS.
 */

export function childSessionSecret() {
  return requireServerEnv("CHILD_SESSION_SECRET");
}

export async function getKidsDevice() {
  await connection();
  const token = (await cookies()).get(KIDS_DEVICE_COOKIE)?.value;
  if (!token || token.length < 20) return null;

  const { data } = await createAdminClient()
    .from("child_access_devices")
    .select("id, family_id, label")
    .eq("token_hash", await sha256Hex(token))
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  return data;
}

/** Children of the device's family who can be picked on the Kids screen. */
export async function listKidsForDevice(familyId: string) {
  const admin = createAdminClient();
  const [{ data: children }, { data: family }] = await Promise.all([
    admin
      .from("child_profiles")
      .select("id, first_name, display_name, avatar_emoji")
      .eq("family_id", familyId)
      .eq("is_active", true)
      .order("created_at"),
    admin.from("families").select("name").eq("id", familyId).single(),
  ]);
  const { data: pins } = await admin
    .from("child_pins")
    .select("child_id, locked_until")
    .in("child_id", (children ?? []).map((c) => c.id));
  const pinByChild = new Map((pins ?? []).map((p) => [p.child_id, p]));
  return {
    familyName: family?.name ?? "Your family",
    kids: (children ?? []).map((c) => ({
      id: c.id,
      name: c.display_name || c.first_name,
      avatar: c.avatar_emoji,
      hasPin: pinByChild.has(c.id),
      locked: Boolean(pinByChild.get(c.id)?.locked_until && new Date(pinByChild.get(c.id)!.locked_until!) > new Date()),
    })),
  };
}

/** The active child session, re-validated against the database. */
export async function getKidSession() {
  await connection();
  // Without a secret no session can have been issued, so reading never throws (the app runs before setup).
  const secret = getServerEnv().CHILD_SESSION_SECRET;
  if (!secret) return null;
  const store = await cookies();
  const payload = await verifyToken<ChildSessionPayload>(store.get(CHILD_SESSION_COOKIE)?.value, secret);
  if (!payload) return null;

  const device = await getKidsDevice();
  if (!device || device.id !== payload.deviceId || device.family_id !== payload.familyId) return null;

  const { data: child } = await createAdminClient()
    .from("child_profiles")
    .select("*, families(name, timezone)")
    .eq("id", payload.childId)
    .eq("family_id", payload.familyId)
    .eq("is_active", true)
    .maybeSingle();
  if (!child) return null;
  // `sessionExp` identifies this sign-in (used to greet the child once per sign-in).
  return { child, deviceId: device.id, sessionExp: payload.exp };
}

export async function requireKidSession() {
  const session = await getKidSession();
  if (!session) redirect("/kids");
  return session;
}

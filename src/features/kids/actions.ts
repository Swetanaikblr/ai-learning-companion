"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  CHILD_SESSION_COOKIE,
  CHILD_SESSION_MAX_AGE,
  KIDS_DEVICE_COOKIE,
  kidsCookieOptions,
} from "@/lib/auth/kids-cookies";
import { signToken } from "@/lib/auth/signed-token";
import { createAdminClient } from "@/lib/supabase/admin";
import { isValidCompanionName } from "@/features/companion/script";
import { childSessionSecret, getKidSession, getKidsDevice } from "./session";

const pinInput = z.object({ childId: z.uuid(), pin: z.string().regex(/^\d{4,6}$/) });

export interface PinResult {
  error?: string;
  locked?: boolean;
}

/** Checks a child's PIN on a trusted device and starts a child session. */
export async function enterPin(input: { childId: string; pin: string }): Promise<PinResult> {
  const parsed = pinInput.safeParse(input);
  if (!parsed.success) return { error: "That PIN doesn't look right. Try again!" };

  const device = await getKidsDevice();
  if (!device) return { error: "Kids mode isn't set up on this device. Ask a parent to open it." };

  const admin = createAdminClient();
  const { data: child } = await admin
    .from("child_profiles")
    .select("id")
    .eq("id", parsed.data.childId)
    .eq("family_id", device.family_id)
    .eq("is_active", true)
    .maybeSingle();
  if (!child) return { error: "We couldn't find that profile." };

  const { data: status, error } = await admin.rpc("verify_child_pin", {
    target_child_id: child.id,
    candidate_pin: parsed.data.pin,
  });
  if (error) return { error: "Something went wrong. Please try again." };
  if (status === "locked") return { locked: true, error: "Too many tries. Ask a parent to help, or wait 15 minutes." };
  if (status === "no_pin") return { error: "Ask a parent to set your PIN first." };
  if (status !== "ok") return { error: "Oops, wrong PIN. Try again!" };

  const token = await signToken(
    { childId: child.id, familyId: device.family_id, deviceId: device.id, exp: Math.floor(Date.now() / 1000) + CHILD_SESSION_MAX_AGE },
    childSessionSecret(),
  );
  (await cookies()).set(CHILD_SESSION_COOKIE, token, kidsCookieOptions(CHILD_SESSION_MAX_AGE));
  await Promise.all([
    admin.from("child_access_devices").update({ last_used_at: new Date().toISOString() }).eq("id", device.id),
    // Counted for the admin analytics (who signed in and when; nothing else).
    admin.from("kid_sign_ins").insert({ child_id: child.id, family_id: device.family_id, device_id: device.id }),
  ]);
  redirect("/kids/home");
}

/** Back to the profile picker. */
export async function switchProfile() {
  (await cookies()).delete(CHILD_SESSION_COOKIE);
  redirect("/kids");
}

/** Removes Kids mode from this browser and returns to the parent login. */
export async function exitKidsMode() {
  const store = await cookies();
  store.delete(CHILD_SESSION_COOKIE);
  store.delete(KIDS_DEVICE_COOKIE);
  redirect("/login");
}

/** The child renames their companion (letters only, up to 20 characters). */
export async function renameCompanion(name: string): Promise<{ ok: boolean; error?: string }> {
  const session = await getKidSession();
  if (!session) return { ok: false, error: "Please pick your profile again." };
  const clean = String(name ?? "").replace(/\s+/g, " ").trim();
  if (!isValidCompanionName(clean)) return { ok: false, error: "Use letters only, up to 20." };
  const { error } = await createAdminClient().from("child_preferences").update({ companion_name: clean }).eq("child_id", session.child.id);
  return error ? { ok: false, error: "Couldn't save that name. Try again!" } : { ok: true };
}

/** Remembers the browser voice the child picked for their companion. */
export async function setCompanionVoice(voice: string | null): Promise<{ ok: boolean }> {
  const session = await getKidSession();
  if (!session) return { ok: false };
  const value = typeof voice === "string" && voice.trim() ? voice.trim().slice(0, 120) : null;
  const { error } = await createAdminClient().from("child_preferences").update({ companion_voice: value }).eq("child_id", session.child.id);
  return { ok: !error };
}

import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { addPlay, allowanceOf, normalise, type AllowanceState, type Limits } from "./allowance";

/** Current game allowance for a child (Kids mode; admin client scoped to the child). */
export async function getAllowance(childId: string, limits: Limits) {
  const { data } = await createAdminClient().from("game_allowance").select("played_seconds, last_beat_at, locked_until").eq("child_id", childId).maybeSingle();
  const now = new Date();
  return allowanceOf(normalise(data as AllowanceState | null, now, limits), now, limits);
}

/** Records up to a minute of play and returns the allowance (locks when time is up). */
export async function recordPlay(childId: string, seconds: number, limits: Limits) {
  const admin = createAdminClient();
  const { data } = await admin.from("game_allowance").select("played_seconds, last_beat_at, locked_until").eq("child_id", childId).maybeSingle();
  const now = new Date();
  const next = addPlay(normalise(data as AllowanceState | null, now, limits), seconds, now, limits);
  await admin.from("game_allowance").upsert({ child_id: childId, ...next }, { onConflict: "child_id" });
  return allowanceOf(next, now, limits);
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireParent } from "@/lib/auth/parent";
import { KID_APP_KEYS } from "../apps";

type Result = { ok: true } | { ok: false; error: string };

const settingsSchema = z.object({
  disabledApps: z.array(z.enum(KID_APP_KEYS as [string, ...string[]])).max(KID_APP_KEYS.length),
  exerciseEvery: z.number().int().min(10).max(240).nullable(),
  waterEvery: z.number().int().min(10).max(240).nullable(),
  sound: z.boolean(),
  gameMinutes: z.number().int().min(5).max(180),
  gameLockMinutes: z.number().int().min(15).max(1440),
  screenLimit: z.number().int().min(15).max(600).nullable(),
  quietStart: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  quietEnd: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
});

/** Saves a child's Kids-mode apps, break reminders and game limits (parent's own client, RLS). */
export async function saveKidSettings(childId: string, input: unknown): Promise<Result> {
  if (!z.uuid().safeParse(childId).success) return { ok: false, error: "Child not found." };
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the settings." };
  const ctx = await requireParent();
  const { data: child } = await ctx.supabase.from("child_profiles").select("id").eq("id", childId).eq("family_id", ctx.family.id).maybeSingle();
  if (!child) return { ok: false, error: "Child not found." };
  const s = parsed.data;
  const { error } = await ctx.supabase
    .from("child_preferences")
    .update({
      disabled_apps: s.disabledApps,
      exercise_reminder_minutes: s.exerciseEvery,
      water_reminder_minutes: s.waterEvery,
      reminder_sound: s.sound,
      game_minutes: s.gameMinutes,
      game_lock_minutes: s.gameLockMinutes,
      daily_screen_time_limit_minutes: s.screenLimit,
      // Quiet hours need both times (and different ones); otherwise they're off.
      quiet_hours_start: s.quietStart && s.quietEnd && s.quietStart !== s.quietEnd ? s.quietStart : null,
      quiet_hours_end: s.quietStart && s.quietEnd && s.quietStart !== s.quietEnd ? s.quietEnd : null,
    })
    .eq("child_id", child.id);
  if (error) {
    console.error("[kid settings]", error.message);
    return { ok: false, error: "Couldn't save. Please try again." };
  }
  revalidatePath(`/children/${childId}/apps`);
  return { ok: true };
}

/** Lets the child play again now (clears the game lock and play time). */
export async function unlockGames(childId: string): Promise<Result> {
  if (!z.uuid().safeParse(childId).success) return { ok: false, error: "Child not found." };
  const ctx = await requireParent();
  const { error } = await ctx.supabase.from("game_allowance").update({ locked_until: null, played_seconds: 0 }).eq("child_id", childId);
  if (error) return { ok: false, error: "Couldn't unlock. Please try again." };
  revalidatePath(`/children/${childId}/apps`);
  return { ok: true };
}

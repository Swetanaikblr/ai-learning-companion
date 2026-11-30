import "server-only";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";
import { dayKey } from "@/features/progress/summary";
import type { KidAppKey } from "./apps";
import { lockState, nowMinutes, type KidLock } from "./limits";
import { getKidSession, requireKidSession } from "./session";

type ChildRow = Database["public"]["Tables"]["child_profiles"]["Row"];

/** The parent's Kids-mode settings for a child: switched-off apps, break reminders and game limits. */
export async function getKidSettings(child: Pick<ChildRow, "id">) {
  const { data } = await createAdminClient()
    .from("child_preferences")
    .select("disabled_apps, exercise_reminder_minutes, water_reminder_minutes, reminder_sound, game_minutes, game_lock_minutes, daily_screen_time_limit_minutes, quiet_hours_start, quiet_hours_end")
    .eq("child_id", child.id)
    .maybeSingle();
  return {
    disabledApps: data?.disabled_apps ?? [],
    exerciseEvery: data ? data.exercise_reminder_minutes : 30,
    waterEvery: data ? data.water_reminder_minutes : 30,
    sound: data?.reminder_sound ?? true,
    gameMinutes: data?.game_minutes ?? 30,
    gameLockMinutes: data?.game_lock_minutes ?? 180,
    screenLimit: data?.daily_screen_time_limit_minutes || null,
    quietStart: data?.quiet_hours_start ?? null,
    quietEnd: data?.quiet_hours_end ?? null,
  };
}

/** Is Kids mode resting now (quiet hours, or today's screen time used up)? Tests stay open regardless. */
export async function getKidLock(child: ChildRow & { families?: { timezone?: string | null } | null }, settings?: Awaited<ReturnType<typeof getKidSettings>>): Promise<KidLock> {
  const s = settings ?? (await getKidSettings(child));
  if (!s.screenLimit && !(s.quietStart && s.quietEnd)) return { locked: false };
  const timeZone = child.families?.timezone || "Asia/Kolkata";
  const now = new Date();
  let usedMinutes = 0;
  if (s.screenLimit) {
    const today = dayKey(now.toISOString(), timeZone);
    const { data } = await createAdminClient()
      .from("app_usage")
      .select("started_at, active_seconds")
      .eq("child_id", child.id)
      .gte("started_at", new Date(now.getTime() - 30 * 3600_000).toISOString())
      .limit(2000);
    usedMinutes = Math.floor((data ?? []).filter((u) => dayKey(u.started_at, timeZone) === today).reduce((n, u) => n + u.active_seconds, 0) / 60);
  }
  return lockState({ nowMin: nowMinutes(now, timeZone), quietStart: s.quietStart, quietEnd: s.quietEnd, limitMinutes: s.screenLimit, usedMinutes });
}

/** A Kids page for one app: sends the child home if the parent switched that app off, or it's rest time (Tests stay open). */
export async function requireKidApp(app: KidAppKey) {
  const session = await requireKidSession();
  const settings = await getKidSettings(session.child);
  if (settings.disabledApps.includes(app)) redirect(`/kids/home?off=${app}`);
  if (app !== "tests" && (await getKidLock(session.child, settings)).locked) redirect("/kids/home");
  return { ...session, settings };
}

/** The same check for API routes: null when there's no child session or the app is off. */
export async function kidAppSession(app: KidAppKey) {
  const session = await getKidSession();
  if (!session) return { session: null, off: false } as const;
  const settings = await getKidSettings(session.child);
  const resting = app !== "tests" && (await getKidLock(session.child, settings)).locked;
  return { session, off: settings.disabledApps.includes(app) || resting, settings } as const;
}

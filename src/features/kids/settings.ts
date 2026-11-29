import "server-only";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";
import type { KidAppKey } from "./apps";
import { getKidSession, requireKidSession } from "./session";

type ChildRow = Database["public"]["Tables"]["child_profiles"]["Row"];

/** The parent's Kids-mode settings for a child: switched-off apps, break reminders and game limits. */
export async function getKidSettings(child: Pick<ChildRow, "id">) {
  const { data } = await createAdminClient()
    .from("child_preferences")
    .select("disabled_apps, exercise_reminder_minutes, water_reminder_minutes, reminder_sound, game_minutes, game_lock_minutes")
    .eq("child_id", child.id)
    .maybeSingle();
  return {
    disabledApps: data?.disabled_apps ?? [],
    exerciseEvery: data ? data.exercise_reminder_minutes : 30,
    waterEvery: data ? data.water_reminder_minutes : 30,
    sound: data?.reminder_sound ?? true,
    gameMinutes: data?.game_minutes ?? 30,
    gameLockMinutes: data?.game_lock_minutes ?? 180,
  };
}

/** A Kids page for one app: sends the child home if the parent switched that app off. */
export async function requireKidApp(app: KidAppKey) {
  const session = await requireKidSession();
  const settings = await getKidSettings(session.child);
  if (settings.disabledApps.includes(app)) redirect(`/kids/home?off=${app}`);
  return { ...session, settings };
}

/** The same check for API routes: null when there's no child session or the app is off. */
export async function kidAppSession(app: KidAppKey) {
  const session = await getKidSession();
  if (!session) return { session: null, off: false } as const;
  const settings = await getKidSettings(session.child);
  return { session, off: settings.disabledApps.includes(app), settings } as const;
}

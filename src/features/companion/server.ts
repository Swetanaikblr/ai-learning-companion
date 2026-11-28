import "server-only";
import { buildGreeting, nowInTimezone } from "@/features/kids/greeting";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";
import { companionGreeting, companionTagline, dayPart, formatClock, suggestedReplies, type CompanionContext } from "./script";
import { blockRange, currentBlock, isDone, isOvernight, nextBlock, previousDay } from "./timetable";

type ChildRow = Database["public"]["Tables"]["child_profiles"]["Row"];

/**
 * Everything the Kids home needs about "now" for this child: the companion's
 * name and voice, the greeting it speaks, and today's plan. Every query is
 * scoped to the verified child id (Kids mode uses the admin client).
 */
export async function getCompanionState(child: ChildRow) {
  const admin = createAdminClient();
  const { data: family } = await admin.from("families").select("name, timezone").eq("id", child.family_id).maybeSingle();
  const timezone = family?.timezone ?? "Asia/Kolkata";
  const now = nowInTimezone(timezone);
  const [hour, minute] = now.time.split(":").map(Number);

  const [{ data: prefs }, { data: today }, { data: interests }, { data: yesterday }] = await Promise.all([
    admin.from("child_preferences").select("*").eq("child_id", child.id).maybeSingle(),
    admin
      .from("timetable_entries")
      .select("id, title, activity_type, start_time, end_time")
      .eq("child_id", child.id)
      .eq("day_of_week", now.day)
      .eq("is_active", true)
      .order("start_time"),
    admin.from("child_interests").select("interest").eq("child_id", child.id).limit(8),
    // Last night's overnight activities (e.g. Sleep 22:00–07:00) may still be running this morning.
    admin
      .from("timetable_entries")
      .select("id, title, activity_type, start_time, end_time")
      .eq("child_id", child.id)
      .eq("day_of_week", previousDay(now.day))
      .eq("is_active", true),
  ]);

  const hhmm = now.time;
  const plan = today ?? [];
  const current = currentBlock(plan, yesterday ?? [], hhmm);
  const next = nextBlock(plan, hhmm);
  const name = child.display_name || child.first_name;
  const companionName = prefs?.companion_name ?? "Echo";

  const ctx: CompanionContext = {
    childName: name,
    companionName,
    greetingStyle: prefs?.greeting_style,
    tone: prefs?.tutor_tone,
    hour,
    minute,
    day: now.day,
    current: current ? { title: current.title, activity_type: current.activity_type } : null,
    next: next ? { title: next.title, start_time: next.start_time.slice(0, 5) } : null,
    interests: (interests ?? []).map((i) => i.interest),
  };
  const greeting = companionGreeting(ctx);

  return {
    name,
    familyName: family?.name ?? "",
    timezone,
    clock: formatClock(hour, minute),
    dayPart: dayPart(ctx),
    companion: {
      name: companionName,
      voice: prefs?.companion_voice ?? null,
      voiceGender: (prefs?.companion_voice_gender ?? "female") as "female" | "male",
      tagline: companionTagline(prefs?.tutor_tone),
      language: prefs?.preferred_language ?? "en",
    },
    greeting,
    styleGreeting: buildGreeting(prefs?.greeting_style ?? "cheerful", name, hour),
    suggestions: suggestedReplies(ctx),
    plan: plan.map((e) => ({ ...e, done: isDone(e, hhmm), now: e.id === current?.id, range: blockRange(e), overnight: isOvernight(e) })),
    prefs: {
      dailyGoal: prefs?.daily_study_goal_minutes ?? 60,
      sessionLength: prefs?.session_length_minutes ?? 30,
      breakEvery: prefs?.break_interval_minutes ?? 25,
      healthReminders: prefs?.health_reminders_enabled ?? true,
    },
  };
}

export type CompanionState = Awaited<ReturnType<typeof getCompanionState>>;

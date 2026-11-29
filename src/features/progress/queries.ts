import "server-only";
import type { ParentContext } from "@/lib/auth/parent";
import { dayKey, summarize, type WellbeingRow } from "./summary";

/** Everything the learning dashboard shows for one child over the last `days` days (RLS: the parent's own children only). */
export async function loadProgress(ctx: ParentContext, childId: string, days: number) {
  const since = new Date(Date.now() - (days + 1) * 86_400_000).toISOString();
  const timeZone = ctx.family.timezone || "Asia/Kolkata";
  const [{ data: usage }, { data: messages }, { data: prefs }, { data: wellbeing }] = await Promise.all([
    ctx.supabase.from("app_usage").select("module, detail, started_at, active_seconds").eq("child_id", childId).gte("started_at", since).limit(5000),
    ctx.supabase
      .from("conversation_messages")
      .select("role, content, content_blocks, created_at")
      .eq("child_id", childId)
      .in("role", ["user", "assistant"])
      .gte("created_at", since)
      .limit(5000),
    ctx.supabase.from("child_preferences").select("daily_study_goal_minutes, companion_name").eq("child_id", childId).maybeSingle(),
    ctx.supabase
      .from("wellbeing_days")
      .select("day, water_glasses, water_breaks, exercise_routines")
      .eq("child_id", childId)
      .gte("day", dayKey(since, timeZone)),
  ]);
  return {
    summary: summarize((usage ?? []) as never, messages ?? [], { days, timeZone, dailyGoalMinutes: prefs?.daily_study_goal_minutes ?? 60, wellbeing: (wellbeing ?? []) as WellbeingRow[] }),
    companionName: prefs?.companion_name ?? "Echo",
  };
}

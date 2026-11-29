import "server-only";
import type { ParentContext } from "@/lib/auth/parent";
import { dayKey, summarize, type QuizRow, type WellbeingRow } from "./summary";

/** Everything the learning dashboard shows for one child over the last `days` days (RLS: the parent's own children only). */
export async function loadProgress(ctx: ParentContext, childId: string, days: number) {
  const since = new Date(Date.now() - (days + 1) * 86_400_000).toISOString();
  const timeZone = ctx.family.timezone || "Asia/Kolkata";
  const [{ data: usage }, { data: messages }, { data: prefs }, { data: wellbeing }, { data: attempts }] = await Promise.all([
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
    ctx.supabase
      .from("quiz_attempts")
      .select("percentage, submitted_at, quizzes(title, chapter_id, subject_id)")
      .eq("child_id", childId)
      .not("submitted_at", "is", null)
      .gte("submitted_at", since)
      .limit(500),
  ]);
  const subjectIds = [...new Set((attempts ?? []).map((a) => (a.quizzes as { subject_id: string | null } | null)?.subject_id).filter((x): x is string => Boolean(x)))];
  const { data: subjects } = subjectIds.length ? await ctx.supabase.schema("academic").from("subjects").select("id, name").in("id", subjectIds) : { data: [] as { id: string; name: string }[] };
  const subjectName = new Map((subjects ?? []).map((x) => [x.id, x.name]));
  const quizzes: QuizRow[] = (attempts ?? []).map((a) => {
    const quiz = a.quizzes as { title: string; chapter_id: string | null; subject_id: string | null } | null;
    return { chapter_id: quiz?.chapter_id ?? null, title: quiz?.title ?? "Quiz", percentage: Number(a.percentage ?? 0), submitted_at: a.submitted_at!, subject: quiz?.subject_id ? subjectName.get(quiz.subject_id) ?? null : null };
  });
  return {
    summary: summarize((usage ?? []) as never, messages ?? [], { days, timeZone, dailyGoalMinutes: prefs?.daily_study_goal_minutes ?? 60, wellbeing: (wellbeing ?? []) as WellbeingRow[], quizzes }),
    companionName: prefs?.companion_name ?? "Echo",
  };
}

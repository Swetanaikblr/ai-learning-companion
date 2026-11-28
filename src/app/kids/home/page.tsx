import { Suspense } from "react";
import { Spinner } from "@/components/ui/spinner";
import { activityMeta } from "@/features/children/options";
import { switchProfile } from "@/features/kids/actions";
import { buildGreeting, nowInTimezone } from "@/features/kids/greeting";
import { requireKidSession } from "@/features/kids/session";
import { createAdminClient } from "@/lib/supabase/admin";

async function KidHome() {
  const { child } = await requireKidSession();
  const admin = createAdminClient();
  const timezone = child.families?.timezone ?? "Asia/Kolkata";
  const now = nowInTimezone(timezone);

  // Admin client: every query is scoped to the verified child id.
  const [{ data: prefs }, { data: today }, { data: subjects }, { data: interests }] = await Promise.all([
    admin.from("child_preferences").select("*").eq("child_id", child.id).single(),
    admin
      .from("timetable_entries")
      .select("id, title, activity_type, start_time, end_time")
      .eq("child_id", child.id)
      .eq("day_of_week", now.day)
      .eq("is_active", true)
      .order("start_time"),
    admin.from("child_subjects").select("subject_id").eq("child_id", child.id),
    admin.from("child_interests").select("interest").eq("child_id", child.id),
  ]);
  const { data: subjectNames } = await admin
    .schema("academic")
    .from("subjects")
    .select("id, name")
    .in("id", (subjects ?? []).map((s) => s.subject_id))
    .order("display_order");

  const name = child.display_name || child.first_name;
  const greeting = buildGreeting(prefs?.greeting_style ?? "cheerful", name, now.hour);
  const next = (today ?? []).find((e) => e.end_time.slice(0, 5) > now.time);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-white text-4xl shadow-md dark:bg-slate-800" aria-hidden>
            {child.avatar_emoji}
          </span>
          <div>
            <h1 className="text-2xl font-bold sm:text-3xl">{greeting.title}</h1>
            <p className="text-slate-600 dark:text-slate-300">{greeting.subtitle}</p>
          </div>
        </div>
        <form action={switchProfile}>
          <button type="submit" className="rounded-full bg-white/80 px-4 py-2 text-sm font-semibold shadow-sm hover:bg-white dark:bg-slate-800">
            Switch
          </button>
        </form>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        <Tile emoji="🎯" title="Today's goal" value={`${prefs?.daily_study_goal_minutes ?? 60} min`} />
        <Tile emoji="⏱️" title="Study bursts" value={`${prefs?.session_length_minutes ?? 30} min`} hint={`Break every ${prefs?.break_interval_minutes ?? 25} min`} />
        <Tile emoji="⏭️" title="Up next" value={next ? next.title : "Free time!"} hint={next ? `${next.start_time.slice(0, 5)}–${next.end_time.slice(0, 5)}` : undefined} />
      </div>

      <section className="rounded-3xl bg-white/80 p-6 shadow-sm dark:bg-slate-800/70">
        <h2 className="mb-4 text-lg font-bold">Today&apos;s plan</h2>
        {today?.length ? (
          <ol className="flex flex-col gap-2">
            {today.map((e) => {
              const done = e.end_time.slice(0, 5) <= now.time;
              return (
                <li key={e.id} className={`flex items-center gap-3 rounded-2xl px-4 py-3 ${done ? "opacity-50" : "bg-amber-50 dark:bg-slate-700/60"}`}>
                  <span className="text-2xl" aria-hidden>{activityMeta(e.activity_type).emoji}</span>
                  <span className="flex-1 font-semibold">{e.title}</span>
                  <span className="text-sm tabular-nums text-slate-500 dark:text-slate-300">{e.start_time.slice(0, 5)}–{e.end_time.slice(0, 5)}</span>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="text-slate-600 dark:text-slate-300">Nothing planned today. Enjoy! 🎉</p>
        )}
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-3xl bg-white/80 p-6 shadow-sm dark:bg-slate-800/70">
          <h2 className="mb-3 text-lg font-bold">My subjects</h2>
          <ul className="flex flex-wrap gap-2">
            {(subjectNames ?? []).map((s) => (
              <li key={s.id} className="rounded-full bg-sky-100 px-3 py-1 text-sm font-semibold text-sky-900 dark:bg-sky-900/50 dark:text-sky-100">{s.name}</li>
            ))}
          </ul>
        </section>
        <section className="rounded-3xl bg-white/80 p-6 shadow-sm dark:bg-slate-800/70">
          <h2 className="mb-3 text-lg font-bold">Things I love</h2>
          <ul className="flex flex-wrap gap-2">
            {(interests ?? []).length ? (interests ?? []).map((i) => (
              <li key={i.interest} className="rounded-full bg-pink-100 px-3 py-1 text-sm font-semibold text-pink-900 dark:bg-pink-900/40 dark:text-pink-100">{i.interest}</li>
            )) : <li className="text-sm text-slate-500">Tell a parent what you love!</li>}
          </ul>
        </section>
      </div>

      {prefs?.health_reminders_enabled ? (
        <p className="rounded-2xl bg-emerald-100 px-4 py-3 text-sm font-medium text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100">
          💧 Remember: sip water, rest your eyes every 20 minutes and stretch when you take a break.
        </p>
      ) : null}
    </div>
  );
}

function Tile({ emoji, title, value, hint }: { emoji: string; title: string; value: string; hint?: string }) {
  return (
    <div className="rounded-3xl bg-white/80 p-5 shadow-sm dark:bg-slate-800/70">
      <p className="text-sm font-medium text-slate-500 dark:text-slate-300"><span aria-hidden>{emoji}</span> {title}</p>
      <p className="mt-1 text-xl font-bold">{value}</p>
      {hint ? <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p> : null}
    </div>
  );
}

export default function KidHomePage() {
  return (
    <main className="px-4 py-8 sm:py-12">
      <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
        <KidHome />
      </Suspense>
    </main>
  );
}

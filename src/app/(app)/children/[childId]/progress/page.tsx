import { IntroCard } from "@/features/guide/components/intro-card";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, SearchX } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { DayColumns, HBarChart, Meter } from "@/features/progress/charts";
import { loadProgress } from "@/features/progress/queries";
import { WATER_GOAL, formatMinutes, insights } from "@/features/progress/summary";
import { TOPIC_LABELS, type ChatTopic } from "@/features/companion/topics";
import { ChatReport, getChildChatReport } from "@/features/tutor/parent";
import { requireParent } from "@/lib/auth/parent";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = { title: "Learning dashboard" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RANGES = [
  { days: 1, label: "Today" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
] as const;

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
        {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
      </CardContent>
    </Card>
  );
}

async function Dashboard({ params, searchParams }: PageProps<"/children/[childId]/progress">) {
  const [{ childId }, query, ctx] = await Promise.all([params, searchParams, requireParent()]);
  const days = RANGES.find((r) => String(r.days) === query.range)?.days ?? 7;
  if (!UUID.test(childId)) return <NotFound />;

  // The parent's own client: row-level security only returns their own children's data.
  const { data: child } = await ctx.supabase
    .from("child_profiles")
    .select("id, first_name, display_name, avatar_emoji, grade_id")
    .eq("id", childId)
    .eq("family_id", ctx.family.id)
    .maybeSingle();
  if (!child) return <NotFound />;

  const [{ summary: s, companionName }, report, { data: drawingRows }, { data: practice }] = await Promise.all([
    loadProgress(ctx, child.id, days),
    getChildChatReport(ctx.supabase, child.id),
    ctx.supabase.from("media_assets").select("id, title, storage_path, updated_at").eq("child_id", child.id).eq("kind", "drawing").order("updated_at", { ascending: false }).limit(8),
    ctx.supabase.from("practice_attempts").select("id, title, asked, correct, partly, answers, created_at").eq("child_id", child.id).gt("asked", 0).order("created_at", { ascending: false }).limit(5),
  ]);
  const { data: drawingUrls } = drawingRows?.length ? await ctx.supabase.storage.from("family-files").createSignedUrls(drawingRows.map((d) => d.storage_path), 3600) : { data: [] };
  const drawings = (drawingRows ?? []).map((d, i) => ({ id: d.id, title: d.title ?? "Drawing", url: drawingUrls?.[i]?.signedUrl ?? "", updatedAt: d.updated_at })).filter((d) => d.url);
  const name = child.display_name || child.first_name;
  const dayLabel = (key: string) => {
    const d = new Date(`${key}T12:00:00`);
    return {
      label: days <= 7 ? d.toLocaleDateString("en-IN", { weekday: "short" }) : d.toLocaleDateString("en-IN", { day: "numeric" }),
      full: d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }),
    };
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-3xl dark:bg-brand-950/50" aria-hidden>
          {child.avatar_emoji}
        </span>
        <div className="flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">{name}&apos;s learning dashboard</h1>
          <p className="text-sm text-muted-foreground">Class {child.grade_id} · what {name} did in Kids mode and how learning is going</p>
        </div>
        <nav className="flex rounded-lg border border-border bg-surface p-1" aria-label="Time range">
          {RANGES.map((r) => (
            <Link
              key={r.days}
              href={`/children/${child.id}/progress?range=${r.days}`}
              aria-current={r.days === days ? "page" : undefined}
              className={cn("rounded-md px-3 py-1.5 text-sm font-medium", r.days === days ? "bg-brand-600 text-white" : "text-muted-foreground hover:text-foreground")}
            >
              {r.label}
            </Link>
          ))}
        </nav>
      </div>
      <IntroCard guide="dashboard" audience="parent" />

      <Card className="border-brand-200 bg-brand-50/50 dark:border-brand-900 dark:bg-brand-950/30">
        <CardContent className="p-5">
          <h2 className="mb-2 text-sm font-semibold">How it&apos;s going</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {insights(s, name, days).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Time in app" value={formatMinutes(s.totalMinutes)} hint={days > 1 ? `${s.activeDays} of ${days} days active` : undefined} />
        <Stat label="Study time" value={formatMinutes(s.studyMinutes)} hint={`Today ${s.todayStudyMinutes} of ${s.dailyGoalMinutes} min goal`} />
        <Stat label="Questions asked" value={String(s.questions.total)} hint={s.questions.concerns ? `⚠ ${s.questions.concerns} to look at` : "No concerns"} />
        <Stat label="Subjects studied" value={String(s.subjects.length)} hint={s.subjects.length ? s.subjects.map((x) => x.name).join(", ") : "None yet"} />
        <Stat label="Book pages studied" value={String(s.pagesStudied)} hint={`${s.chapters.length} chapter${s.chapters.length === 1 ? "" : "s"}`} />
        <Stat label="Understanding" value={s.understanding === null ? "–" : `${s.understanding}%`} hint="Average when explaining pages back" />
        <Stat label="Quizzes" value={s.quizzes.average === null ? "–" : `${s.quizzes.average}%`} hint={`${s.quizzes.taken} quiz${s.quizzes.taken === 1 ? "" : "zes"} taken`} />
        <Stat
          label="Hobbies & play"
          value={formatMinutes(s.hobbies.minutes)}
          hint={s.hobbies.minutes ? s.hobbies.items.filter((h) => h.minutes).map((h) => `${h.label} ${h.minutes}m`).join(" · ") : "Drawing, Move, videos, games"}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Time per subject</CardTitle>
            <CardDescription>Studying chapters, with chapters covered and quizzes taken in each subject.</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <HBarChart
              unit="min"
              empty={`No subject studied ${days === 1 ? "today" : "in this period"}.`}
              rows={s.subjects.map((x) => ({ label: x.name, value: x.minutes, note: [x.chapters ? `${x.chapters} chapter${x.chapters === 1 ? "" : "s"}` : "", x.quizzes ? `${x.quizzes} quiz${x.quizzes === 1 ? "" : "zes"}` : ""].filter(Boolean).join(" · ") || undefined }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Hobbies & play</CardTitle>
            <CardDescription>Time spent drawing, moving, watching videos and playing games.</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <HBarChart unit="min" empty={`No hobby time ${days === 1 ? "today" : "in this period"}.`} rows={s.hobbies.items.filter((h) => h.minutes).map((h) => ({ label: h.label, value: h.minutes }))} />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Time by module</CardTitle>
            <CardDescription>Minutes the page was on screen.</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <HBarChart
              unit="min"
              empty={`No time recorded ${days === 1 ? "today" : "in this period"}.`}
              rows={s.modules.map((m) => ({ label: m.label, value: m.minutes, note: `${Math.round(m.share * 100)}% of time` }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{days === 1 ? "Today" : "Time per day"}</CardTitle>
            <CardDescription>Total minutes in the app each day.</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <DayColumns
              unit="min"
              days={s.daily.map((d) => ({ ...dayLabel(d.day), value: d.minutes, extra: d.studyMinutes ? `${d.studyMinutes} min studying` : undefined }))}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Water, breaks &amp; exercise</CardTitle>
          <CardDescription>
            Glasses of water {name} logged each day (goal {WATER_GOAL}), water breaks from study sessions, and time actually spent exercising in Move.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 p-5 lg:grid-cols-[1fr_2fr]">
          <div className="grid grid-cols-2 gap-3 self-start">
            <Stat label="Water today" value={`${s.wellbeing.todayGlasses} / ${WATER_GOAL}`} hint="glasses" />
            <Stat label="Water a day" value={s.wellbeing.averageGlasses === null ? "–" : String(s.wellbeing.averageGlasses)} hint="average glasses" />
            <Stat label="Water breaks" value={String(s.wellbeing.waterBreaks)} hint="during study" />
            <Stat
              label="Exercise"
              value={formatMinutes(s.wellbeing.exerciseMinutes)}
              hint={`${s.wellbeing.routines} full routine${s.wellbeing.routines === 1 ? "" : "s"} finished`}
            />
          </div>
          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">Glasses of water per day</p>
            <DayColumns
              unit="glasses"
              days={s.wellbeing.daily.map((d) => ({
                ...dayLabel(d.day),
                value: d.glasses,
                extra: [d.breaks ? `${d.breaks} water break${d.breaks === 1 ? "" : "s"}` : "", d.exerciseMinutes ? `${d.exerciseMinutes} min exercise` : "", d.routines ? `${d.routines} routine${d.routines === 1 ? "" : "s"}` : ""]
                  .filter(Boolean)
                  .join(", ") || undefined,
              }))}
            />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
        <Card>
          <CardHeader>
            <CardTitle>What {name} asks about</CardTitle>
            <CardDescription>Messages to the companion and study buddy, sorted by topic.</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <HBarChart
              unit="messages"
              empty="No questions in this period."
              rows={(Object.keys(TOPIC_LABELS) as ChatTopic[])
                .map((t) => ({ label: `${TOPIC_LABELS[t].emoji} ${TOPIC_LABELS[t].label}`, value: s.questions.topics[t] }))
                .filter((r) => r.value > 0)
                .sort((a, b) => b.value - a.value)}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Chapters studied</CardTitle>
            <CardDescription>Pages covered, time, how well {name} explained pages back, and the latest quiz score.</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            {s.chapters.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="pb-2 pr-3 font-medium">Chapter</th>
                      <th className="pb-2 pr-3 font-medium">Pages</th>
                      <th className="pb-2 pr-3 font-medium">Time</th>
                      <th className="pb-2 pr-3 font-medium">Understanding</th>
                      <th className="pb-2 pr-3 font-medium">Quiz</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.chapters.map((c) => (
                      <tr key={c.key} className="border-t border-border">
                        <td className="py-2 pr-3">
                          <span className="font-medium">{c.chapter}</span>
                          <span className="block text-xs text-muted-foreground">
                            {[c.subject, c.modes.map((m) => ({ read: "read aloud", explain: "explained", self: "read it myself", questions: "questions", guide: "step-by-step help" })[m] ?? m).join(", ")].filter(Boolean).join(" · ")}
                          </span>
                        </td>
                        <td className="py-2 pr-3 tabular-nums">{c.pages}</td>
                        <td className="py-2 pr-3 tabular-nums">{formatMinutes(c.minutes)}</td>
                        <td className="py-2 pr-3">
                          <Meter value={c.understanding} />
                          {c.checks ? <span className="text-[11px] text-muted-foreground">{c.checks} check{c.checks === 1 ? "" : "s"}</span> : null}
                        </td>
                        <td className="py-2 pr-3">
                          {c.quiz === null ? <span className="text-xs text-muted-foreground">–</span> : <Meter value={c.quiz} />}
                          {c.quizzes > 1 ? <span className="text-[11px] text-muted-foreground">latest of {c.quizzes}</span> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">No chapters studied in this period.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {practice?.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Oral practice from notes</CardTitle>
            <CardDescription>{companionName} asked questions from your study materials; {name} answered aloud and was checked against the notes.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 p-5">
            {practice.map((p) => {
              const answers = (p.answers ?? []) as { q: string; expected: string; answer: string; verdict: string; feedback: string }[];
              return (
                <details key={p.id} className="rounded-lg border border-border p-3 text-sm">
                  <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{p.title}</span>
                    <span className="text-muted-foreground">
                      {p.correct}/{p.asked} right{p.partly ? `, ${p.partly} almost` : ""} · {new Date(p.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: ctx.family.timezone || "Asia/Kolkata" })}
                    </span>
                  </summary>
                  <ol className="mt-3 flex flex-col gap-2">
                    {answers.map((a, i) => (
                      <li key={i} className="rounded-md bg-muted/50 p-2">
                        <p className="font-medium">
                          {a.verdict === "correct" ? "✅" : a.verdict === "partly" ? "🟡" : "❌"} {a.q}
                        </p>
                        <p className="text-muted-foreground">Said: {a.answer || "(no answer)"}</p>
                        <p className="text-muted-foreground">Notes: {a.expected}</p>
                      </li>
                    ))}
                  </ol>
                </details>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      {drawings.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{name}&apos;s drawings</CardTitle>
            <CardDescription>The latest pictures saved in the Sketchpad.</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {drawings.map((d) => (
                <li key={d.id}>
                  <a href={d.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-border hover:shadow-md">
                    {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from private storage */}
                    <img src={d.url} alt={d.title} className="aspect-[16/10] w-full bg-white object-cover" />
                  </a>
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {d.title} · {new Date(d.updatedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: ctx.family.timezone || "Asia/Kolkata" })}
                  </p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <ChatReport name={name} companionName={companionName} report={report} />
    </div>
  );
}

function NotFound() {
  return (
    <EmptyState
      icon={SearchX}
      title="Child not found"
      description="This profile doesn't exist or isn't part of your family."
      action={<Link href="/dashboard" className={buttonVariants()}>Back to your family</Link>}
    />
  );
}

export default function ProgressPage(props: PageProps<"/children/[childId]/progress">) {
  return (
    <>
      <Link href="/dashboard" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> All children
      </Link>
      <Suspense fallback={<Spinner />}>
        <Dashboard {...props} />
      </Suspense>
    </>
  );
}

import { IntroCard } from "@/features/guide/components/intro-card";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { requireKidApp } from "@/features/kids/settings";
import { listChildExams } from "@/features/tests/exam";
import { UsageTracker } from "@/features/usage/usage-tracker";

export const metadata = { title: "My tests" };

const STAGE_LABEL: Record<string, string> = {
  writing: "In progress",
  uploading: "Send your photos",
  reading: "Being read",
  checking: "Help me read a word",
  marking: "Being marked",
};

async function Tests() {
  const { child } = await requireKidApp("tests");
  const exams = await listChildExams(child);
  const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: child.families?.timezone || "Asia/Kolkata" });
  const upcoming = exams.filter((e) => e.stage !== "marked").reverse();
  const done = exams.filter((e) => e.stage === "marked");

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">
      <UsageTracker module="test" />
      <header className="mb-6 flex items-center gap-3">
        <Link href="/kids/home" className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm hover:bg-slate-50" aria-label="Back to home">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div>
          <h1 className="text-2xl font-extrabold">My tests 📝</h1>
          <p className="text-sm text-slate-500">Tests Mum or Dad set for you. I&apos;ll ring an alarm when it&apos;s time.</p>
        </div>
      </header>
      <IntroCard guide="tests" audience="child" storageId={child.id} />

      <section className="rounded-3xl bg-white p-5 shadow-sm">
        <h2 className="mb-3 font-bold">Coming up</h2>
        {upcoming.length ? (
          <ul className="flex flex-col gap-2">
            {upcoming.map((e) => (
              <li key={e.id}>
                <Link href={`/kids/tests/${e.id}`} className="flex items-center gap-3 rounded-2xl bg-indigo-50/60 px-4 py-3 hover:bg-indigo-50">
                  <span className="text-2xl" aria-hidden>📄</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{e.title}</span>
                    <span className="text-sm text-slate-500">
                      {when(e.scheduledAt)} · {e.minutes} min · {e.totalMarks} marks
                    </span>
                  </span>
                  {e.stage ? <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">{STAGE_LABEL[e.stage] ?? e.stage}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No tests coming up. 🎉</p>
        )}
      </section>

      {done.length ? (
        <section className="mt-5 rounded-3xl bg-white p-5 shadow-sm">
          <h2 className="mb-3 font-bold">My results</h2>
          <ul className="flex flex-col gap-2">
            {done.map((e) => {
              const pct = e.totalMarks ? (e.score ?? 0) / e.totalMarks : 0;
              return (
                <li key={e.id}>
                  <Link href={`/kids/tests/${e.id}`} className="flex items-center gap-3 rounded-2xl bg-slate-50 px-4 py-3 hover:bg-slate-100">
                    <span className="min-w-0 flex-1 truncate font-semibold">{e.title}</span>
                    <span className={`rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums ${pct >= 0.8 ? "bg-emerald-100 text-emerald-800" : pct >= 0.5 ? "bg-sky-100 text-sky-800" : "bg-amber-100 text-amber-800"}`}>
                      {e.score}/{e.totalMarks}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </main>
  );
}

export default function KidsTestsPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
      <Tests />
    </Suspense>
  );
}

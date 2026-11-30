import { IntroCard } from "@/features/guide/components/intro-card";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { requireKidApp } from "@/features/kids/settings";
import { QuizPicker } from "@/features/quiz/components/quiz-picker";
import { recentQuizResults, recentlyStudied } from "@/features/quiz/server";
import { listStudyChapters } from "@/features/study/server";
import { UsageTracker } from "@/features/usage/usage-tracker";

export const metadata = { title: "Quiz" };

async function Quizzes() {
  const { child } = await requireKidApp("quiz");
  const [subjects, studied, results] = await Promise.all([listStudyChapters(child), recentlyStudied(child), recentQuizResults(child)]);
  const label = new Map(subjects.flatMap((s) => s.chapters.map((c) => [c.id, { label: `Ch ${c.chapter_number}: ${c.title}`, subject: s.name }] as const)));
  const suggested = studied
    .filter((c) => label.has(c.chapterId))
    .map((c) => ({ id: c.chapterId, ...label.get(c.chapterId)!, note: c.pages.length ? `You studied p. ${c.pages.slice(0, 6).join(", ")}${c.pages.length > 6 ? "…" : ""}` : "Recently studied" }));

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-6 sm:py-8">
      <UsageTracker module="quiz" />
      <header className="mb-6 flex items-center gap-3">
        <Link href="/kids/home" className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm hover:bg-slate-50" aria-label="Back to home">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div>
          <h1 className="text-2xl font-extrabold">Quiz time! ❓</h1>
          <p className="text-sm text-slate-500">Pick a chapter. I&apos;ll make a fresh quiz from your book.</p>
        </div>
      </header>
      <IntroCard guide="quiz" audience="child" storageId={child.id} />

      {results.length ? (
        <section className="mb-6 rounded-3xl bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-sm font-bold text-slate-700">My recent scores</h2>
          <ul className="flex flex-wrap gap-2">
            {results.map((r) => (
              <li key={r.id}>
                <Link href={`/kids/quiz/${r.quizId}`} className="inline-flex items-center gap-2 rounded-full bg-slate-50 px-3 py-1.5 text-sm hover:bg-slate-100">
                  <span className="max-w-48 truncate">{r.title}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${r.percentage >= 80 ? "bg-emerald-100 text-emerald-800" : r.percentage >= 50 ? "bg-sky-100 text-sky-800" : "bg-amber-100 text-amber-800"}`}>
                    {r.score}/{r.max}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {subjects.length ? (
        <QuizPicker suggested={suggested} subjects={subjects.map((s) => ({ name: s.name, chapters: s.chapters.map((c) => ({ id: c.id, label: `Ch ${c.chapter_number}: ${c.title}`, subject: s.name })) }))} />
      ) : (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-4xl" aria-hidden>📚</p>
          <p className="mt-2 font-semibold">No books for your class yet</p>
        </div>
      )}
    </main>
  );
}

export default function QuizPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
      <Quizzes />
    </Suspense>
  );
}

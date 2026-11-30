import { IntroCard } from "@/features/guide/components/intro-card";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, BookOpen } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { requireKidApp } from "@/features/kids/settings";
import { UsageTracker } from "@/features/usage/usage-tracker";
import { listStudyChapters } from "@/features/study/server";

export const metadata = { title: "Study" };

async function Chapters() {
  const { child } = await requireKidApp("study");
  const subjects = await listStudyChapters(child);
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-6 sm:py-8">
      <UsageTracker module="study" />
      <header className="mb-6 flex items-center gap-3">
        <Link href="/kids/home" className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm hover:bg-slate-50" aria-label="Back to home">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="flex-1">
          <h1 className="text-2xl font-extrabold">Study a chapter 📖</h1>
          <p className="text-sm text-slate-500">Pick a chapter. I can read it to you, explain it, or listen while you read.</p>
        </div>
        <Link href="/kids/tutor?mode=study" className="hidden rounded-full bg-white px-4 py-2 text-sm font-semibold shadow-sm hover:bg-slate-50 sm:inline-flex">
          Ask a question instead
        </Link>
      </header>
      <IntroCard guide="study" audience="child" storageId={child.id} />

      {subjects.length ? (
        <div className="flex flex-col gap-6">
          {subjects.map((s) => (
            <section key={s.id}>
              <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-500">{s.name}</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {s.chapters.map((c) => (
                  <li key={c.id}>
                    <Link
                      href={`/kids/study/${c.id}`}
                      className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 font-bold text-indigo-700">{c.chapter_number}</span>
                      <span className="min-w-0 flex-1 truncate font-semibold text-slate-800">{c.title}</span>
                      <BookOpen className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-4xl" aria-hidden>📚</p>
          <p className="mt-2 font-semibold">No books for your class yet</p>
          <p className="text-sm text-slate-500">Ask a grown-up to add your textbooks.</p>
        </div>
      )}
    </main>
  );
}

export default function StudyPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
      <Chapters />
    </Suspense>
  );
}

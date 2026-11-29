"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { startChapterQuiz } from "../actions";

interface Chapter {
  id: string;
  label: string;
  subject: string;
  note?: string;
}

/** Choose a chapter and a size; the quiz is written for them on the spot. */
export function QuizPicker({ suggested, subjects }: { suggested: Chapter[]; subjects: { name: string; chapters: Chapter[] }[] }) {
  const router = useRouter();
  const [size, setSize] = useState<5 | 10>(5);
  const [making, setMaking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();

  const make = (chapterId: string) => {
    setError(null);
    setMaking(chapterId);
    start(async () => {
      const res = await startChapterQuiz(chapterId, size);
      if (res.ok) router.push(`/kids/quiz/${res.quizId}`);
      else {
        setError(res.error);
        setMaking(null);
      }
    });
  };

  const tile = (c: Chapter) => (
    <li key={c.id}>
      <button
        type="button"
        disabled={making !== null}
        onClick={() => make(c.id)}
        className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-violet-200 hover:shadow-md disabled:opacity-60"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-violet-50 text-xl" aria-hidden>
          {making === c.id ? "⏳" : "❓"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-slate-800">{c.label}</span>
          <span className="block truncate text-xs text-slate-500">{making === c.id ? "Writing your quiz… (about 10 seconds)" : [c.subject, c.note].filter(Boolean).join(" · ")}</span>
        </span>
      </button>
    </li>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3 rounded-3xl bg-white p-4 shadow-sm">
        <span className="text-sm font-semibold text-slate-700">How many questions?</span>
        {([5, 10] as const).map((n) => (
          <button key={n} type="button" onClick={() => setSize(n)} aria-pressed={size === n} className={cn("rounded-full px-4 py-1.5 text-sm font-semibold", size === n ? "bg-violet-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200")}>
            {n} questions
          </button>
        ))}
      </div>
      {error ? <p className="rounded-2xl bg-rose-50 px-4 py-2 text-sm text-rose-800">{error}</p> : null}

      {suggested.length ? (
        <section>
          <h2 className="mb-2 flex items-center gap-1.5 text-sm font-bold uppercase tracking-wide text-violet-700">
            <Sparkles className="h-4 w-4" /> Chapters you studied
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">{suggested.map(tile)}</ul>
        </section>
      ) : null}

      {subjects.map((s) => (
        <section key={s.name}>
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-500">{s.name}</h2>
          <ul className="grid gap-2 sm:grid-cols-2">{s.chapters.map(tile)}</ul>
        </section>
      ))}
    </div>
  );
}

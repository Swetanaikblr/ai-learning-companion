"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ChevronRight, Volume2, VolumeX, X } from "lucide-react";
import { playApplause } from "@/features/companion/sounds";
import { chooseVoice, loadVoices, speak, stopSpeaking } from "@/features/companion/voice";
import { UsageTracker } from "@/features/usage/usage-tracker";
import { cn } from "@/lib/utils/cn";
import { completeQuiz, submitAnswer } from "../actions";
import type { QuizView } from "../server";

type Feedback = { correct: boolean; correctAnswer: string; explanation: string | null };

export function QuizPlayer({ quiz, childName, voice: savedVoice, voiceGender }: { quiz: QuizView; childName: string; voice: string | null; voiceGender: "female" | "male" }) {
  const router = useRouter();
  const firstOpen = quiz.questions.findIndex((q) => !q.answered);
  const [index, setIndex] = useState(firstOpen === -1 ? quiz.questions.length - 1 : firstOpen);
  const [feedback, setFeedback] = useState<Record<string, Feedback>>(() =>
    Object.fromEntries(quiz.questions.filter((q) => q.answered).map((q) => [q.id, { correct: q.answered!.correct === true, correctAnswer: q.answered!.correctAnswer, explanation: q.answered!.explanation }])),
  );
  const [picked, setPicked] = useState<Record<string, number | boolean | string>>(() =>
    Object.fromEntries(quiz.questions.filter((q) => q.answered).map((q) => [q.id, q.answered!.response as number | boolean | string])),
  );
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ score: number; max: number; percentage: number } | null>(
    quiz.status !== "in_progress" && quiz.maxScore ? { score: Number(quiz.score ?? 0), max: Number(quiz.maxScore), percentage: Math.round((Number(quiz.score ?? 0) / Number(quiz.maxScore)) * 100) } : null,
  );
  const [voice, setVoice] = useState<string | null>(savedVoice);
  const [muted, setMuted] = useState(false);
  const spoken = useRef<string | null>(null);

  const q = quiz.questions[index];
  const done = feedback[q.id];
  const answeredCount = Object.keys(feedback).length;
  const correctCount = Object.values(feedback).filter((f) => f.correct).length;

  useEffect(() => {
    void loadVoices().then((list) => setVoice(chooseVoice(list, savedVoice, "en", voiceGender)?.name ?? savedVoice));
    return () => stopSpeaking();
  }, [savedVoice, voiceGender]);

  // Read each new question aloud once.
  useEffect(() => {
    if (muted || result || done || spoken.current === q.id || !voice) return;
    spoken.current = q.id;
    const options = q.type === "single_choice" ? ` ${q.options.map((o, i) => `${"ABCD"[i]}: ${o}.`).join(" ")}` : q.type === "true_false" ? " True or false?" : "";
    speak(`Question ${q.position}. ${q.prompt}${options}`, { voiceName: voice });
  }, [q, done, muted, voice, result]);

  const answer = async (response: number | boolean | string) => {
    if (busy || done) return;
    setBusy(true);
    setError(null);
    setPicked((p) => ({ ...p, [q.id]: response }));
    const res = await submitAnswer(quiz.attemptId, q.id, response);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      setPicked((p) => {
        const next = { ...p };
        delete next[q.id];
        return next;
      });
      return;
    }
    setFeedback((f) => ({ ...f, [q.id]: res }));
    if (!muted) speak(res.correct ? ["Correct!", "Yes, well done!", "Spot on!", "You got it!"][q.position % 4] : `Not quite. The answer is ${res.correctAnswer}.`, { voiceName: voice });
  };

  const finish = async () => {
    setBusy(true);
    const res = await completeQuiz(quiz.attemptId);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setResult(res);
    if (res.percentage >= 80) playApplause();
    if (!muted) {
      speak(
        res.percentage >= 80
          ? `Fantastic, ${childName}! You scored ${res.score} out of ${res.max}!`
          : res.percentage >= 50
            ? `Good effort, ${childName}! ${res.score} out of ${res.max}. Let's look at the ones to practise.`
            : `${res.score} out of ${res.max}. Every quiz helps you learn! Let's review the answers together.`,
        { voiceName: voice },
      );
    }
    router.refresh();
  };

  if (result) {
    const stars = result.percentage >= 90 ? 3 : result.percentage >= 60 ? 2 : result.percentage >= 30 ? 1 : 0;
    const wrong = quiz.questions.filter((x) => feedback[x.id] && !feedback[x.id].correct);
    return (
      <div className="flex flex-col gap-5">
        <UsageTracker module="quiz" />
        <div className="rounded-3xl border border-emerald-100 bg-gradient-to-b from-emerald-50 to-white p-8 text-center shadow-sm">
          <p className="text-5xl" aria-label={`${stars} of 3 stars`}>{"⭐".repeat(stars)}{"☆".repeat(3 - stars)}</p>
          <h2 className="mt-3 text-3xl font-extrabold">
            {result.score} / {result.max}
          </h2>
          <p className="mt-1 text-slate-600">{result.percentage >= 80 ? "Amazing work!" : result.percentage >= 50 ? "Good effort! A little more practice and you'll ace it." : "Keep going! Review the answers below and try again."}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link href="/kids/quiz" className="rounded-full bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white">Another quiz</Link>
            <Link href="/kids/study" className="rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold">Study the chapter</Link>
          </div>
        </div>
        {wrong.length ? (
          <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="mb-3 font-bold">Let&apos;s practise these</h3>
            <ol className="flex flex-col gap-3">
              {wrong.map((x) => (
                <li key={x.id} className="rounded-2xl bg-amber-50 p-3 text-sm">
                  <p className="font-semibold">{x.prompt}</p>
                  <p className="mt-1">
                    ✅ <strong>{feedback[x.id].correctAnswer}</strong>
                    {feedback[x.id].explanation ? `: ${feedback[x.id].explanation}` : ""}
                  </p>
                  {x.page ? <p className="mt-1 text-xs text-slate-500">📖 {x.page}</p> : null}
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <UsageTracker module="quiz" />
      <header className="flex items-center gap-3">
        <Link href="/kids/quiz" onClick={() => stopSpeaking()} className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm hover:bg-slate-50" aria-label="Back to quizzes">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Quiz</p>
          <h1 className="truncate text-xl font-extrabold">{quiz.title}</h1>
        </div>
        <span className="rounded-full bg-white px-3 py-1 text-sm font-semibold shadow-sm tabular-nums">✅ {correctCount} / {answeredCount}</span>
        <button type="button" onClick={() => { stopSpeaking(); setMuted((m) => !m); }} className="flex h-9 w-9 items-center justify-center rounded-full bg-white shadow-sm" aria-label={muted ? "Read questions aloud" : "Stop reading aloud"}>
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
      </header>

      <div className="flex gap-1.5" aria-label={`Question ${index + 1} of ${quiz.questions.length}`}>
        {quiz.questions.map((x, i) => (
          <button
            key={x.id}
            type="button"
            onClick={() => setIndex(i)}
            className={cn("h-2 flex-1 rounded-full", i === index ? "bg-indigo-600" : feedback[x.id] ? (feedback[x.id].correct ? "bg-emerald-400" : "bg-rose-300") : "bg-slate-200")}
            aria-label={`Question ${i + 1}`}
          />
        ))}
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-sm font-semibold text-indigo-600">
          Question {index + 1} of {quiz.questions.length}
          {q.type === "true_false" ? " · True or false?" : q.type === "short_answer" ? " · Type your answer" : ""}
        </p>
        <h2 className="mt-2 text-xl font-bold leading-snug sm:text-2xl">{q.prompt}</h2>

        {q.type === "short_answer" ? (
          <form
            className="mt-5 flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (typed.trim()) void answer(typed.trim());
            }}
          >
            <input
              value={done ? String(picked[q.id] ?? "") : typed}
              onChange={(e) => setTyped(e.target.value)}
              disabled={Boolean(done) || busy}
              maxLength={300}
              placeholder="Your answer…"
              className="h-12 flex-1 rounded-2xl border border-slate-200 px-4 text-base outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100 disabled:bg-slate-50"
            />
            {!done ? (
              <button type="submit" disabled={busy || !typed.trim()} className="h-12 rounded-2xl bg-indigo-600 px-6 font-semibold text-white disabled:opacity-50">
                {busy ? "Checking…" : "Check"}
              </button>
            ) : null}
          </form>
        ) : (
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            {(q.type === "true_false" ? ["True", "False"] : q.options).map((option, i) => {
              const value: number | boolean = q.type === "true_false" ? i === 0 : i;
              const chosen = picked[q.id] === value;
              const isRight = done && option === done.correctAnswer;
              return (
                <button
                  key={option}
                  type="button"
                  disabled={Boolean(done) || busy}
                  onClick={() => void answer(value)}
                  className={cn(
                    "flex items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left font-medium transition",
                    !done && "border-slate-200 hover:border-indigo-300 hover:bg-indigo-50",
                    isRight && "border-emerald-400 bg-emerald-50",
                    done && chosen && !done.correct && "border-rose-300 bg-rose-50",
                    done && !chosen && !isRight && "border-slate-100 opacity-60",
                  )}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold">
                    {isRight ? <Check className="h-4 w-4 text-emerald-600" /> : done && chosen ? <X className="h-4 w-4 text-rose-500" /> : q.type === "true_false" ? (i === 0 ? "T" : "F") : "ABCD"[i]}
                  </span>
                  {option}
                </button>
              );
            })}
          </div>
        )}

        {done ? (
          <div className={cn("mt-5 rounded-2xl p-4", done.correct ? "bg-emerald-50" : "bg-amber-50")}>
            <p className="font-bold">{done.correct ? "🎉 Correct!" : `Not quite. The answer is: ${done.correctAnswer}`}</p>
            {done.explanation ? <p className="mt-1 text-sm text-slate-700">{done.explanation}</p> : null}
            {!done.correct && q.page ? <p className="mt-1 text-xs text-slate-500">📖 Look again at {q.page.toLowerCase()}</p> : null}
          </div>
        ) : null}
        {error ? <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-2 text-sm text-rose-800">{error}</p> : null}

        <div className="mt-6 flex justify-end">
          {index + 1 < quiz.questions.length ? (
            <button type="button" disabled={!done} onClick={() => { setTyped(""); setIndex(index + 1); }} className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-5 py-2.5 font-semibold text-white disabled:opacity-30">
              Next <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button type="button" disabled={answeredCount < quiz.questions.length || busy} onClick={() => void finish()} className="rounded-full bg-emerald-600 px-6 py-2.5 font-semibold text-white disabled:opacity-30">
              {busy ? "…" : "See my score"}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

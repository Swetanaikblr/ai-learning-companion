"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Keyboard, Mic, RotateCcw, SkipForward, Volume2 } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { playApplause } from "@/features/companion/sounds";
import { chooseVoice, listen, listeningSupported, loadVoices, primeSpeech, speak, stopSpeaking, type VoiceGender } from "@/features/companion/voice";
import { UsageTracker } from "@/features/usage/usage-tracker";
import { cn } from "@/lib/utils/cn";

interface PracticeSet {
  id: string;
  title: string;
  collection: string | null;
  subject: string | null;
  questions: number | null;
}
interface Props {
  childName: string;
  companionName: string;
  voice: string | null;
  voiceGender: VoiceGender;
  language: string;
  sets: PracticeSet[];
  recent: { id: string; title: string; asked: number; correct: number; partly: number; created_at: string }[];
  /** Materials saved only as links the AI couldn't read. */
  linksOnly?: number;
}
type Verdict = "correct" | "partly" | "wrong";
interface Checked {
  verdict: Verdict;
  feedback: string;
  expected: string;
  missing: string[];
}

const noSubscribe = () => () => {};
const PRAISE: Record<Verdict, string> = { correct: "✅ Well done!", partly: "🟡 Almost there!", wrong: "💪 Let's learn this one" };

/** Oral practice: the companion asks questions from the teacher's notes, the child answers aloud, and the answer is checked against the notes. */
export function PracticeRoom({ childName, companionName, voice, voiceGender, language, sets, recent, linksOnly = 0 }: Props) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<{ key: string; q: string }[]>([]);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [interim, setInterim] = useState("");
  const [listening, setListening] = useState(false);
  const [typing, setTyping] = useState(false);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [tries, setTries] = useState(0);
  const [results, setResults] = useState<Verdict[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceName, setVoiceName] = useState<string | null>(voice);
  const stopListen = useRef<() => void>(() => {});
  const lang = language === "hi" ? "hi-IN" : "en-IN";
  const canListen = useSyncExternalStore(noSubscribe, listeningSupported, () => true);
  const groups = [...new Set(sets.map((s) => s.collection).filter((c): c is string => Boolean(c)))];
  const subjects = [...new Set(sets.map((s) => s.subject).filter((c): c is string => Boolean(c)))];
  const done = attemptId !== null && index >= questions.length;

  useEffect(() => {
    void loadVoices().then((list) => setVoiceName(chooseVoice(list, voice, language, voiceGender)?.name ?? voice));
    return () => {
      stopSpeaking();
      stopListen.current();
    };
  }, [voice, language, voiceGender]);

  const say = useCallback((text: string, after?: () => void) => speak(text, { voiceName, lang, onEnd: after }), [voiceName, lang]);

  const check = useCallback(
    async (text: string, attempt: string, key: string, triesSoFar: number) => {
      stopListen.current();
      setListening(false);
      setBusy("Checking your answer…");
      setError(null);
      try {
        const res = await fetch("/api/kids/practice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "check", attemptId: attempt, key, answer: text, final: triesSoFar >= 1 }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "I couldn't check that. Try again!");
        const result = data as Checked;
        setChecked(result);
        setTries(triesSoFar + 1);
        // The round counts the last try: correct, or the second try.
        if (result.verdict === "correct" || triesSoFar >= 1) setResults((r) => [...r, result.verdict]);
        const spoken = result.verdict === "correct" ? result.feedback : `${result.feedback} ${triesSoFar >= 1 ? "" : "Want to try again?"}`;
        say(spoken);
      } catch (e) {
        setError(e instanceof Error ? e.message : "I couldn't check that. Try again!");
      } finally {
        setBusy(null);
      }
    },
    [say],
  );

  // Listens for the answer; quietly listens again through short silences (the child may be thinking).
  const startListening = useCallback(
    function listenNow(attempt: string, key: string, triesSoFar: number, rounds = 0): void {
      if (!canListen) {
        setTyping(true);
        return;
      }
      stopSpeaking();
      stopListen.current();
      setInterim("");
      let heard = false;
      let cancelled = false;
      const stop = listen({
        lang,
        onStart: () => setListening(true),
        onInterim: (t) => setInterim(t),
        onFinal: (t) => {
          heard = true;
          setInterim("");
          setAnswer(t);
          void check(t, attempt, key, triesSoFar);
        },
        onError: (err) => {
          if (err === "not-allowed" || err === "service-not-allowed") {
            setError("Please allow the microphone, or type your answer.");
            setTyping(true);
          }
        },
        onEnd: () => {
          setListening(false);
          if (heard || cancelled) return;
          if (rounds < 3) setTimeout(() => !cancelled && listenNow(attempt, key, triesSoFar, rounds + 1), 250);
        },
      });
      stopListen.current = () => {
        cancelled = true;
        stop();
      };
    },
    [canListen, lang, check],
  );

  const ask = (i: number, list = questions, attempt = attemptId) => {
    stopListen.current();
    setIndex(i);
    setAnswer("");
    setInterim("");
    setChecked(null);
    setTries(0);
    setError(null);
    if (!attempt) return;
    if (i >= list.length) return;
    say(`Question ${i + 1}. ${list[i].q}`, () => startListening(attempt, list[i].key, 0));
  };

  const start = async (ids: string[]) => {
    primeSpeech();
    setBusy("Getting your questions ready…");
    setError(null);
    try {
      const res = await fetch("/api/kids/practice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start", documentIds: ids }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "I couldn't get the questions. Try again!");
      setAttemptId(data.attemptId);
      setQuestions(data.questions);
      setResults([]);
      setBusy(null);
      say(`Let's practise, ${childName}! I'll ask ${data.questions.length} questions from your notes. Answer out loud after each one.`, () => ask(0, data.questions, data.attemptId));
    } catch (e) {
      setBusy(null);
      setError(e instanceof Error ? e.message : "I couldn't get the questions. Try again!");
    }
  };

  const next = () => {
    const i = index + 1;
    if (i >= questions.length) {
      stopListen.current();
      setIndex(i);
      const correct = results.filter((r) => r === "correct").length;
      if (correct / Math.max(1, questions.length) >= 0.7) playApplause(2.4);
      say(`All done! You got ${correct} out of ${questions.length} right. ${correct === questions.length ? "Perfect score!" : "Practise the ones in yellow and red, and you'll know them all!"}`);
      return;
    }
    ask(i);
  };

  const current = questions[index];

  // ---------------------------------------------------------------- choose notes
  if (!attemptId) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <UsageTracker module="practice" />
        <Header />
        <section className="rounded-3xl bg-white p-5 shadow-sm">
          <h2 className="font-bold">Which notes shall we practise?</h2>
          <p className="text-sm text-slate-500">I&apos;ll ask questions from your teacher&apos;s notes. Answer out loud, and I&apos;ll check if it matches your notes.</p>
          {subjects.length || groups.length ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {subjects.map((sub) => (
                <button key={`s-${sub}`} type="button" disabled={Boolean(busy)} onClick={() => void start(sets.filter((s) => s.subject === sub).map((s) => s.id))} className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                  📘 Practise all {sub}
                </button>
              ))}
              {groups.map((g) => (
                <button key={g} type="button" disabled={Boolean(busy)} onClick={() => void start(sets.filter((s) => s.collection === g).map((s) => s.id))} className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-60">
                  🎯 Practise all of {g}
                </button>
              ))}
            </div>
          ) : null}
          {sets.length ? (
            <ul className="mt-4 flex flex-col gap-2">
              {sets.map((s) => (
                <li key={s.id}>
                  <label className={cn("flex cursor-pointer items-center gap-3 rounded-2xl px-4 py-3", chosen.includes(s.id) ? "bg-indigo-50 ring-2 ring-indigo-300" : "bg-slate-50 hover:bg-slate-100")}>
                    <input type="checkbox" className="h-5 w-5 accent-indigo-600" checked={chosen.includes(s.id)} onChange={() => setChosen((c) => (c.includes(s.id) ? c.filter((x) => x !== s.id) : [...c, s.id]))} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">📄 {s.title}</span>
                      <span className="text-xs text-slate-500">
                        {s.subject ? `${s.subject} · ` : ""}
                        {s.collection ? `${s.collection} · ` : ""}
                        {s.questions === null ? "questions get ready when you start" : `${s.questions} question${s.questions === 1 ? "" : "s"}`}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-4 rounded-2xl border border-dashed border-slate-300 p-8 text-center">
              <p className="text-4xl" aria-hidden>
                📝
              </p>
              <p className="mt-2 font-semibold">No notes to practise yet</p>
              <p className="text-sm text-slate-500">
                {linksOnly
                  ? `Your grown-up saved ${linksOnly === 1 ? "a link" : `${linksOnly} links`}, but I can't open ${linksOnly === 1 ? "it" : "them"}. Ask them to upload the notes as a PDF or photos in Study materials, and I'll make questions from them!`
                  : "Ask a grown-up to add your school notes (a PDF or photos of your notebook) in Study materials."}
              </p>
            </div>
          )}
          {sets.length ? (
            <button type="button" disabled={!chosen.length || Boolean(busy)} onClick={() => void start(chosen)} className="mt-4 inline-flex items-center gap-2 rounded-full bg-emerald-600 px-6 py-3 font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
              <Mic className="h-5 w-5" /> Start practice
            </button>
          ) : null}
          {busy ? (
            <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-indigo-700">
              <Spinner className="h-4 w-4" /> {busy}
            </p>
          ) : null}
          {error ? <p className="mt-3 rounded-2xl bg-rose-50 px-4 py-2 text-sm text-rose-800">{error}</p> : null}
        </section>
        {recent.length ? (
          <section className="mt-5 rounded-3xl bg-white p-5 shadow-sm">
            <h2 className="mb-2 text-sm font-bold text-slate-700">My last practice</h2>
            <ul className="flex flex-col gap-1.5 text-sm">
              {recent.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2">
                  <span className="truncate">{r.title}</span>
                  <span className="shrink-0 font-bold tabular-nums">
                    {r.correct}/{r.asked}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    );
  }

  // ---------------------------------------------------------------- results
  if (done) {
    const correct = results.filter((r) => r === "correct").length;
    const partly = results.filter((r) => r === "partly").length;
    return (
      <div className="mx-auto w-full max-w-3xl">
        <UsageTracker module="practice" />
        <Header />
        <section className="rounded-[2rem] bg-white p-8 text-center shadow-sm">
          <p className="text-5xl" aria-hidden>
            {correct === questions.length ? "🏆" : correct / questions.length >= 0.7 ? "🌟" : "💪"}
          </p>
          <p className="mt-2 text-4xl font-extrabold tabular-nums">
            {correct}
            <span className="text-2xl text-slate-400"> / {questions.length}</span>
          </p>
          <p className="mt-1 text-slate-600">
            {correct} right · {partly} almost · {questions.length - correct - partly} to practise
          </p>
          <div className="mt-6 flex justify-center gap-2">
            <button type="button" onClick={() => setAttemptId(null)} className="inline-flex items-center gap-2 rounded-full bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white">
              <RotateCcw className="h-4 w-4" /> Practise again
            </button>
            <Link href="/kids/home" className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-indigo-700 ring-1 ring-indigo-200">
              Home
            </Link>
          </div>
        </section>
      </div>
    );
  }

  // ---------------------------------------------------------------- one question
  const canRetry = checked && checked.verdict !== "correct" && tries < 2;
  return (
    <div className="mx-auto w-full max-w-3xl">
      <UsageTracker module="practice" />
      <Header />
      <section className="rounded-[2rem] bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center justify-between text-sm font-semibold text-slate-500">
          <span>
            Question {index + 1} of {questions.length}
          </span>
          <span className="flex gap-1" aria-label="Progress">
            {questions.map((q, i) => (
              <span key={q.key} className={cn("h-2 w-6 rounded-full", i < results.length ? (results[i] === "correct" ? "bg-emerald-400" : results[i] === "partly" ? "bg-amber-400" : "bg-rose-400") : i === index ? "bg-indigo-400" : "bg-slate-200")} />
            ))}
          </span>
        </div>

        <h2 className="mt-4 text-2xl font-extrabold leading-snug">{current?.q}</h2>
        <button type="button" onClick={() => current && say(current.q)} className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-700">
          <Volume2 className="h-4 w-4" /> Hear it again
        </button>

        {!checked ? (
          <div className="mt-6">
            {listening ? (
              <p className="flex items-center gap-2 font-semibold text-rose-600">
                <span className="h-3 w-3 animate-pulse rounded-full bg-rose-500" /> Listening… {interim ? <span className="font-normal text-slate-500">&ldquo;{interim}&rdquo;</span> : null}
              </p>
            ) : null}
            {typing ? (
              <form
                className="mt-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (answer.trim() && current && attemptId) void check(answer.trim(), attemptId, current.key, tries);
                }}
              >
                <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Type your answer" className="flex-1 rounded-full border border-slate-200 px-4 py-3" aria-label="Your answer" disabled={Boolean(busy)} />
                <button type="submit" disabled={!answer.trim() || Boolean(busy)} className="rounded-full bg-indigo-600 px-5 font-bold text-white disabled:opacity-50">
                  Check
                </button>
              </form>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              {canListen ? (
                <button type="button" disabled={Boolean(busy)} onClick={() => current && attemptId && (primeSpeech(), startListening(attemptId, current.key, tries))} className={cn("inline-flex items-center gap-2 rounded-full px-5 py-3 font-bold text-white", listening ? "bg-rose-500" : "bg-indigo-600 hover:bg-indigo-700")}>
                  <Mic className="h-5 w-5" /> {listening ? "I'm listening" : "Tap to answer"}
                </button>
              ) : null}
              {!typing ? (
                <button type="button" onClick={() => (stopListen.current(), setTyping(true))} className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-4 py-3 text-sm font-semibold text-slate-700">
                  <Keyboard className="h-4 w-4" /> Type instead
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setResults((r) => [...r, "wrong"]);
                  next();
                }}
                className="inline-flex items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold text-slate-500 hover:bg-slate-100"
              >
                <SkipForward className="h-4 w-4" /> Skip
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-6">
            {answer ? <p className="text-sm text-slate-500">You said: &ldquo;{answer}&rdquo;</p> : null}
            <div className={cn("mt-3 rounded-2xl p-4", checked.verdict === "correct" ? "bg-emerald-50" : checked.verdict === "partly" ? "bg-amber-50" : "bg-rose-50")}>
              <p className="text-lg font-bold">{PRAISE[checked.verdict]}</p>
              <p className="mt-1">{checked.feedback}</p>
              {checked.missing.length && checked.verdict !== "correct" ? <p className="mt-1 text-sm text-slate-600">Remember: {checked.missing.join(", ")}</p> : null}
              <p className="mt-3 rounded-xl bg-white/70 px-3 py-2 text-sm">
                <span className="font-semibold">Your notes say:</span> {checked.expected}
              </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {canRetry ? (
                <button type="button" disabled={Boolean(busy)} onClick={() => current && attemptId && (setChecked(null), setAnswer(""), startListening(attemptId, current.key, 1))} className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 font-bold text-indigo-700 ring-1 ring-indigo-200">
                  <RotateCcw className="h-4 w-4" /> Try again
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  // Moving on after a first, not-correct try still counts that try.
                  if (checked.verdict !== "correct" && tries === 1) setResults((r) => [...r, checked.verdict]);
                  next();
                }}
                className="inline-flex items-center gap-2 rounded-full bg-indigo-600 px-5 py-3 font-bold text-white"
              >
                <Check className="h-5 w-5" /> {index + 1 >= questions.length ? "See my score" : "Next question"}
              </button>
            </div>
          </div>
        )}

        {busy ? (
          <p className="mt-4 flex items-center gap-2 font-semibold text-indigo-700" role="status">
            <Spinner className="h-5 w-5" /> {busy}
          </p>
        ) : null}
        {error ? <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-2 text-sm text-rose-800">{error}</p> : null}
        <p className="mt-6 text-xs text-slate-400">{companionName} checks your answer against your teacher&apos;s notes.</p>
      </section>
    </div>
  );
}

function Header() {
  return (
    <header className="mb-5 flex items-center gap-3">
      <Link href="/kids/home" onClick={() => stopSpeaking()} className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm hover:bg-slate-50" aria-label="Back to home">
        <ArrowLeft className="h-5 w-5" />
      </Link>
      <div>
        <h1 className="text-2xl font-extrabold">Practice from my notes 🎤</h1>
        <p className="text-sm text-slate-500">Answer out loud, like an oral test</p>
      </div>
    </header>
  );
}

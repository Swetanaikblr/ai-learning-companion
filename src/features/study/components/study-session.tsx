"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, BookOpen, Check, ChevronLeft, ChevronRight, Mic, Pause, Play, RotateCcw, Volume2 } from "lucide-react";
import { playApplause, playBell } from "@/features/companion/sounds";
import { chooseVoice, listen, listenContinuously, listeningSupported, loadVoices, speak, speechChunks, stopSpeaking } from "@/features/companion/voice";
import { WaterTracker } from "@/features/companion/components/water-tracker";
import { UsageTracker } from "@/features/usage/usage-tracker";
import { cn } from "@/lib/utils/cn";
import { readingCoverage, studyChoice, type Assessment, type StudyPage } from "../pages";

type Mode = "read" | "explain" | "self";
type Stage = "choose" | "presenting" | "pageDone" | "childReading" | "explainBack" | "checking" | "feedback" | "break" | "finished";

export interface StudySessionProps {
  chapter: { id: string; number: number; title: string; subject: string; pages: StudyPage[] };
  childName: string;
  companionName: string;
  voice: string | null;
  voiceGender: "female" | "male";
  language: string;
  /** Minutes of study before a water break (parent setting). */
  breakEveryMinutes: number;
  breakMinutes?: number;
  aiReady: boolean;
}

const MODE_LABEL: Record<Mode, string> = { read: "Reading to you", explain: "Explaining", self: "You read" };

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;

export function StudySession(props: StudySessionProps) {
  const { chapter, childName, companionName } = props;
  const pages = chapter.pages;
  const storeKey = `alc-study-${chapter.id}`;
  const breakEvery = Math.max(5, props.breakEveryMinutes) * 60;
  const breakLength = (props.breakMinutes ?? 5) * 60;
  const lang = props.language === "hi" ? "hi-IN" : "en-IN";

  const [mode, setMode] = useState<Mode | null>(null);
  const [stage, setStage] = useState<Stage>("choose");
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [voice, setVoice] = useState<string | null>(props.voice);
  const [sentence, setSentence] = useState(-1);
  const [explanation, setExplanation] = useState("");
  const [heard, setHeard] = useState({ final: "", interim: "" });
  const [answer, setAnswer] = useState("");
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [studySeconds, setStudySeconds] = useState(0);
  const [breakLeft, setBreakLeft] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  // Where the child stopped last time (stored on this device); hidden once they start.
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const storedPage = useSyncExternalStore(
    () => () => {},
    () => Number(localStorage.getItem(storeKey)) || 0,
    () => 0,
  );
  const saved = !resumeDismissed && storedPage > 0 && storedPage < pages.length ? storedPage : null;
  const [listening, setListening] = useState(false);

  const conversationId = useRef<string | null>(null);
  const stopListen = useRef<() => void>(() => {});
  const abort = useRef<AbortController | null>(null);
  const resumeTo = useRef<{ stage: Stage; index: number } | null>(null);
  const prefetch = useRef(new Map<string, Promise<string>>());

  const page = pages[Math.min(index, pages.length - 1)];
  const sentences = speechChunks(page.text);

  const say = useCallback(
    (text: string, after?: () => void) => speak(text, { voiceName: voice, lang, onEnd: after }),
    [voice, lang],
  );
  const stopAll = useCallback(() => {
    stopSpeaking();
    stopListen.current();
    setListening(false);
    abort.current?.abort();
  }, []);

  // Voice for this child, and where they stopped last time.
  useEffect(() => {
    void loadVoices().then((list) => setVoice(chooseVoice(list, props.voice, props.language, props.voiceGender)?.name ?? props.voice));
    return () => stopAll();
  }, [props.voice, props.language, props.voiceGender, stopAll]);

  useEffect(() => {
    if (mode) localStorage.setItem(storeKey, String(index));
  }, [index, mode, storeKey]);

  // Ask how to study, once the voice is ready.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || stage !== "choose" || !voice) return;
    asked.current = true;
    say(`Chapter ${chapter.number}, ${chapter.title}! Shall I read it aloud, explain it step by step, or would you like to read it yourself?`);
  }, [stage, voice, say, chapter.number, chapter.title]);

  // Next.js keeps recently visited pages alive in the background. When the child
  // leaves, reset to the start screen so opening the chapter again always asks
  // how to study (with "Continue p. N" for where they stopped).
  useLayoutEffect(
    () => () => {
      stopAll();
      setMode(null);
      setStage("choose");
      setIndex(0);
      setPaused(false);
      setSentence(-1);
      setExplanation("");
      setHeard({ final: "", interim: "" });
      setAnswer("");
      setAssessment(null);
      setBreakLeft(0);
      setNotice(null);
      setResumeDismissed(false);
      asked.current = false;
      resumeTo.current = null;
      conversationId.current = null;
    },
    [stopAll],
  );

  // ------------------------------------------------------------------ explanations (AI)
  const fetchExplanation = useCallback(
    (i: number, simpler = false) => {
      const key = `${i}:${simpler}`;
      const cached = prefetch.current.get(key);
      if (cached) return cached;
      const job = (async () => {
        const res = await fetch("/api/kids/study", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chapterId: chapter.id, page: i, action: "explain", simpler, conversationId: conversationId.current }),
        });
        if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "I couldn't explain that just now.");
        conversationId.current ||= res.headers.get("X-Conversation-Id") || null;
        return res.text();
      })();
      prefetch.current.set(key, job);
      job.catch(() => prefetch.current.delete(key));
      return job;
    },
    [chapter.id],
  );

  // ------------------------------------------------------------------ presenting a page
  const finishPage = useCallback(() => {
    setSentence(-1);
    setStage("pageDone");
  }, []);

  const readAloud = useCallback(
    (i: number) => {
      setStage("presenting");
      const parts = speechChunks(pages[i].text);
      const next = (k: number) => {
        if (k >= parts.length) return finishPage();
        setSentence(k);
        say(parts[k], () => next(k + 1));
      };
      next(0);
    },
    [pages, say, finishPage],
  );

  const present = useCallback(
    async (i: number, how: Mode, simpler = false) => {
      stopAll();
      setIndex(i);
      setAssessment(null);
      setAnswer("");
      setHeard({ final: "", interim: "" });
      if (how === "self") {
        setStage("childReading");
        say(i === 0 ? "Go ahead and read the first page aloud. Tap the microphone when you start!" : `Page ${pages[i].page}. Read it aloud when you're ready!`);
        return;
      }
      if (how === "read") return readAloud(i);
      // explain
      if (!props.aiReady) {
        setNotice("Explaining needs the AI to be switched on. I'll read the page to you instead!");
        setMode("read");
        return readAloud(i);
      }
      setStage("presenting");
      setExplanation("");
      try {
        const text = await fetchExplanation(i, simpler);
        setExplanation(text);
        if (i + 1 < pages.length) void fetchExplanation(i + 1).catch(() => {}); // get the next page ready
        say(text, finishPage);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "I couldn't explain that just now.");
        setStage("pageDone");
      }
    },
    [stopAll, say, pages, finishPage, fetchExplanation, props.aiReady, readAloud],
  );

  const start = (how: Mode, from = 0) => {
    setMode(how);
    setResumeDismissed(true);
    setNotice(null);
    void present(from, how);
  };

  const goTo = (i: number) => {
    if (!mode) return;
    if (i >= pages.length) {
      stopAll();
      setStage("finished");
      localStorage.removeItem(storeKey);
      playApplause();
      say(`You finished chapter ${chapter.number}! Amazing work, ${childName}!`);
      return;
    }
    void present(Math.max(0, i), mode);
  };

  // After a page is read or explained, move on by itself (unless paused).
  useEffect(() => {
    if (stage !== "pageDone" || paused || mode === "self") return;
    const timer = setTimeout(() => goTo(index + 1), 4000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, paused, index, mode]);

  // ------------------------------------------------------------------ the child reads, then explains
  const startReading = () => {
    stopSpeaking();
    setListening(true);
    stopListen.current = listenContinuously({
      lang,
      onText: (final, interim) => setHeard({ final, interim }),
      onError: (e) => {
        if (e === "not-allowed" || e === "service-not-allowed") setNotice("Please allow the microphone so I can hear you read.");
        else if (e === "unsupported") setNotice("This browser can't listen. Try Chrome or Edge, or just tap “I've finished”.");
      },
    });
  };
  const doneReading = () => {
    stopListen.current();
    setListening(false);
    setStage("explainBack");
    say("Great reading! Now tell me in your own words: what was this page about?");
  };
  const startExplaining = () => {
    stopSpeaking();
    setListening(true);
    stopListen.current = listenContinuously({
      lang,
      onText: (final, interim) => setAnswer(`${final}${interim ? ` ${interim}` : ""}`.trim()),
      onError: (e) => e === "unsupported" && setNotice("This browser can't listen. Type your explanation instead."),
    });
  };
  const checkUnderstanding = async () => {
    stopListen.current();
    setListening(false);
    const text = answer.trim();
    if (!text) return setNotice("Tell me (or type) what the page was about first!");
    if (!props.aiReady) return setNotice("Checking needs the AI to be switched on. Ask a grown-up!");
    setStage("checking");
    try {
      const res = await fetch("/api/kids/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chapterId: chapter.id,
          page: index,
          action: "assess",
          answer: text,
          readCoverage: readingCoverage(page.text, heard.final),
          conversationId: conversationId.current,
        }),
      });
      const data = (await res.json()) as Assessment & { conversationId?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? "I couldn't check that just now.");
      conversationId.current ||= data.conversationId ?? null;
      setAssessment(data);
      setStage("feedback");
      if (data.verdict === "excellent") playApplause();
      say(data.feedback);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "I couldn't check that just now.");
      setStage("explainBack");
    }
  };

  // ------------------------------------------------------------------ study clock and water breaks
  // Timer callbacks read the latest values through this ref.
  const latest = useRef({ stage, index, mode, say, present, childName });
  useEffect(() => {
    latest.current = { stage, index, mode, say, present, childName };
  });

  const studying = !paused && mode !== null && stage !== "choose" && stage !== "break" && stage !== "finished";
  const clock = useRef(0);
  useEffect(() => {
    if (!studying) return;
    const timer = setInterval(() => {
      clock.current += 1;
      setStudySeconds(clock.current);
      if (clock.current < breakEvery) return;
      // Time for a water break.
      const now = latest.current;
      clearInterval(timer);
      stopAll();
      resumeTo.current = { stage: now.stage, index: now.index };
      clock.current = 0;
      setStudySeconds(0);
      setBreakLeft(breakLength);
      setStage("break");
      void fetch("/api/kids/wellbeing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ waterBreak: true }) }).catch(() => {});
      now.say(`Great work, ${now.childName}! Time for a water break. Drink some water, stretch, and rest your eyes. Come back in ${Math.round(breakLength / 60)} minutes. I'll ring the bell!`);
    }, 1000);
    return () => clearInterval(timer);
  }, [studying, breakEvery, breakLength, stopAll]);

  const breakClock = useRef(0);
  const endBreak = useCallback(() => {
    playBell();
    const back = resumeTo.current;
    resumeTo.current = null;
    setTimeout(() => {
      const now = latest.current;
      now.say(`Welcome back, ${now.childName}! Let's carry on.`, () => {
        if (now.mode) void now.present(back?.index ?? now.index, now.mode);
      });
    }, 1400);
  }, []);

  useEffect(() => {
    if (stage !== "break") return;
    breakClock.current = breakLength;
    const timer = setInterval(() => {
      breakClock.current -= 1;
      setBreakLeft(breakClock.current);
      if (breakClock.current <= 0) {
        clearInterval(timer);
        endBreak();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [stage, breakLength, endBreak]);

  // ------------------------------------------------------------------ voice choice ("read", "explain", "myself")
  const chooseByVoice = () => {
    if (!listeningSupported()) return setNotice("This browser can't listen. Tap a choice instead!");
    stopSpeaking();
    setListening(true);
    stopListen.current = listen({
      lang,
      onFinal: (text) => {
        const choice = studyChoice(text);
        if (choice) start(choice);
        else say("Sorry, I didn't catch that. Say read aloud, explain, or I'll read it myself.");
      },
      onEnd: () => setListening(false),
      onError: () => setListening(false),
    });
  };

  const togglePause = () => {
    if (!paused) stopAll();
    setPaused((p) => !p);
    if (paused && (stage === "presenting" || stage === "pageDone") && mode) void present(index, mode);
  };

  // ------------------------------------------------------------------ view
  const coverage = readingCoverage(page.text, `${heard.final} ${heard.interim}`);
  const tracker = (
    <UsageTracker
      module="study"
      detail={{ chapterId: chapter.id, chapter: `Ch ${chapter.number}: ${chapter.title}`, subject: chapter.subject, mode: stage === "break" ? "break" : (mode ?? "choosing"), pages: mode && stage !== "break" ? [page.page] : [] }}
    />
  );
  const header = (
    <header className="flex flex-wrap items-center gap-3">
      {tracker}
      <Link href="/kids/study" onClick={stopAll} className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm hover:bg-slate-50" aria-label="Back to chapters">
        <ArrowLeft className="h-5 w-5" />
      </Link>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{chapter.subject}</p>
        <h1 className="truncate text-xl font-extrabold sm:text-2xl">
          Chapter {chapter.number}: {chapter.title}
        </h1>
      </div>
      {mode && stage !== "break" && stage !== "finished" ? (
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">{MODE_LABEL[mode]}</span>
          <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold tabular-nums text-slate-600 shadow-sm" title="Study time until the next water break">
            💧 {mmss(breakEvery - studySeconds)}
          </span>
          <button type="button" onClick={togglePause} className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-white" aria-label={paused ? "Resume" : "Pause"}>
            {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
        </div>
      ) : null}
    </header>
  );

  if (stage === "choose") {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-10">
          <span className="text-5xl" aria-hidden>🤖</span>
          <h2 className="mt-3 text-2xl font-extrabold">How shall we study, {childName}?</h2>
          <p className="mt-1 text-slate-600">{pages.length} pages · {companionName} will help you page by page.</p>
          {saved !== null ? (
            <p className="mx-auto mt-4 max-w-md rounded-2xl bg-amber-50 px-4 py-2 text-sm text-amber-900">
              You stopped at page {pages[saved].page} last time. Pick a way to study and choose “Continue”.
            </p>
          ) : null}
          <div className="mx-auto mt-6 grid max-w-2xl gap-3 sm:grid-cols-3">
            {([
              ["read", "📢", "Read it to me", "I read the book aloud, page by page"],
              ["explain", "🧑‍🏫", "Explain it to me", "I explain every page in detail"],
              ["self", "🙋", "I'll read it myself", "You read aloud, then explain it to me"],
            ] as const).map(([value, emoji, title, hint]) => (
              <div key={value} className="flex flex-col gap-2 rounded-2xl border border-slate-200 p-4">
                <span className="text-3xl" aria-hidden>{emoji}</span>
                <span className="font-bold">{title}</span>
                <span className="text-xs text-slate-500">{hint}</span>
                <button type="button" onClick={() => start(value, 0)} className="mt-1 rounded-full bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700">
                  Start
                </button>
                {saved !== null ? (
                  <button type="button" onClick={() => start(value, saved)} className="rounded-full border border-indigo-200 px-3 py-1.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50">
                    Continue p. {pages[saved].page}
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          <button type="button" onClick={chooseByVoice} className={cn("mt-6 inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold", listening ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-700 hover:bg-slate-200")}>
            <Mic className="h-4 w-4" /> {listening ? "Listening…" : "Or just tell me"}
          </button>
          {notice ? <p className="mx-auto mt-4 max-w-md rounded-2xl bg-amber-50 px-4 py-2 text-sm text-amber-900">{notice}</p> : null}
        </div>
      </div>
    );
  }

  if (stage === "break") {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <div className="rounded-3xl border border-sky-100 bg-gradient-to-b from-sky-50 to-white p-8 text-center shadow-sm sm:p-12">
          <p className="text-7xl" aria-hidden>💧</p>
          <h2 className="mt-3 text-3xl font-extrabold">Water break!</h2>
          <p className="mx-auto mt-2 max-w-md text-slate-600">Drink some water, stretch your arms and rest your eyes. I&apos;ll ring the bell when it&apos;s time to come back.</p>
          <p className="mt-6 font-mono text-6xl font-bold tabular-nums text-sky-600">{mmss(breakLeft)}</p>
          <div className="mx-auto mt-6 max-w-md rounded-2xl bg-white/80 p-4 shadow-sm">
            <WaterTracker
              onSaved={(n) =>
                say(n === 0 ? "No water yet? Let's have a glass now!" : n >= 8 ? `Wow, ${n} glasses! Super hydrated!` : `${n} glass${n === 1 ? "" : "es"} so far. Great job, keep sipping!`)
              }
            />
          </div>
          <div className="mt-6 flex justify-center gap-3">
            <Link href="/kids/move" className="rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold hover:bg-slate-50">🤸 Do a stretch break</Link>
            <button type="button" onClick={() => { breakClock.current = 1; }} className="rounded-full bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white">
              I&apos;m back early
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (stage === "finished") {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <div className="rounded-3xl border border-emerald-100 bg-gradient-to-b from-emerald-50 to-white p-8 text-center shadow-sm sm:p-12">
          <p className="text-7xl" aria-hidden>🏆</p>
          <h2 className="mt-3 text-3xl font-extrabold">Chapter finished!</h2>
          <p className="mx-auto mt-2 max-w-md text-slate-600">Amazing work, {childName}. Want to test yourself with a quick quiz?</p>
          <div className="mt-6 flex justify-center gap-3">
            <Link href="/kids/quiz" className="rounded-full bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white">Quiz me</Link>
            <Link href="/kids/study" className="rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold">Another chapter</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {header}
      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        {/* The book page */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-3 flex items-center justify-between gap-2 text-sm text-slate-500">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <BookOpen className="h-4 w-4" /> Page {page.page} <span className="font-normal">· {index + 1} of {pages.length}</span>
            </span>
            <span className="truncate text-xs">{page.topics.join(" · ")}</span>
          </div>
          <div className="max-h-[55vh] overflow-y-auto pr-1 text-[15px] leading-relaxed text-slate-800">
            {mode === "read"
              ? sentences.map((s, i) => (
                  <span key={i} className={cn("transition-colors", i === sentence && "rounded bg-amber-200/70")}>
                    {s}{" "}
                  </span>
                ))
              : page.text.split(/\n{2,}/).map((p, i) => (
                  <p key={i} className="mb-3 whitespace-pre-line">
                    {p}
                  </p>
                ))}
          </div>
          <div className="mt-4 flex items-center justify-between">
            <button type="button" onClick={() => goTo(index - 1)} disabled={index === 0} className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-40">
              <ChevronLeft className="h-4 w-4" /> Back
            </button>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 mx-3">
              <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${((index + 1) / pages.length) * 100}%` }} />
            </div>
            <button type="button" onClick={() => goTo(index + 1)} className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-100">
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </section>

        {/* The companion */}
        <section className="flex flex-col gap-3 rounded-3xl border border-indigo-100 bg-gradient-to-b from-indigo-50/70 to-white p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="text-3xl" aria-hidden>🤖</span>
            <span className="font-bold">{companionName}</span>
            {paused ? <span className="ml-auto rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold">Paused</span> : null}
          </div>

          {stage === "presenting" && mode === "read" ? <p className="text-sm text-slate-600">📢 Reading page {page.page} to you. Follow the yellow highlight!</p> : null}
          {stage === "presenting" && mode === "explain" ? (
            explanation ? <p className="whitespace-pre-line text-[15px] leading-relaxed">{explanation}</p> : <p className="text-sm text-slate-500">🧑‍🏫 Getting ready to explain page {page.page}…</p>
          ) : null}

          {stage === "pageDone" ? (
            <>
              {mode === "explain" && explanation ? <p className="whitespace-pre-line text-[15px] leading-relaxed">{explanation}</p> : null}
              <p className="text-sm font-semibold text-indigo-700">{index + 1 < pages.length ? (paused ? "Paused." : "Moving to the next page…") : "That was the last page!"}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => goTo(index + 1)} className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Next page</button>
                <button type="button" onClick={() => mode && present(index, mode)} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold">
                  <RotateCcw className="h-3.5 w-3.5" /> Again
                </button>
                {mode === "explain" ? (
                  <button type="button" onClick={() => present(index, "explain", true)} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold">Simpler please</button>
                ) : (
                  <button type="button" onClick={() => { setMode("explain"); void present(index, "explain"); }} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold">Explain this page</button>
                )}
              </div>
            </>
          ) : null}

          {stage === "childReading" ? (
            <>
              <p className="text-sm text-slate-600">🙋 Read page {page.page} aloud. I&apos;m listening!</p>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.round(coverage * 100)}%` }} />
              </div>
              <p className="text-xs text-slate-500">{Math.round(coverage * 100)}% of the page read</p>
              {heard.interim ? <p className="text-sm italic text-slate-400">“{heard.interim}”</p> : null}
              <div className="flex flex-wrap gap-2">
                {listening ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700"><Mic className="h-4 w-4 animate-pulse" /> Listening…</span>
                ) : (
                  <button type="button" onClick={startReading} className="inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-sm font-semibold text-white"><Mic className="h-4 w-4" /> Start reading</button>
                )}
                <button type="button" onClick={doneReading} className={cn("inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold", coverage > 0.75 ? "bg-emerald-600 text-white" : "border border-slate-200 bg-white")}>
                  <Check className="h-4 w-4" /> I&apos;ve finished
                </button>
              </div>
            </>
          ) : null}

          {stage === "explainBack" || stage === "checking" ? (
            <>
              <p className="text-sm font-semibold text-slate-700">Now explain page {page.page} in your own words.</p>
              <textarea
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                rows={5}
                placeholder="Speak with the microphone, or type here…"
                className="w-full rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100"
              />
              <div className="flex flex-wrap gap-2">
                {listening ? (
                  <button type="button" onClick={() => { stopListen.current(); setListening(false); }} className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700"><Mic className="h-4 w-4 animate-pulse" /> Stop</button>
                ) : (
                  <button type="button" onClick={startExplaining} className="inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-sm font-semibold text-white"><Mic className="h-4 w-4" /> Speak</button>
                )}
                <button type="button" onClick={() => void checkUnderstanding()} disabled={stage === "checking" || !answer.trim()} className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  {stage === "checking" ? "Checking…" : "Check my explanation"}
                </button>
              </div>
            </>
          ) : null}

          {stage === "feedback" && assessment ? (
            <>
              <div className={cn("rounded-2xl p-4", assessment.verdict === "excellent" ? "bg-emerald-50" : assessment.verdict === "good" ? "bg-sky-50" : "bg-amber-50")}>
                <p className="text-2xl" aria-hidden>{assessment.verdict === "excellent" ? "🎉👏🌟" : assessment.verdict === "good" ? "👍✨" : "💪"}</p>
                <p className="mt-1 font-bold">{assessment.verdict === "excellent" ? "You got it!" : assessment.verdict === "good" ? "Well done!" : "Nice try!"}</p>
                <p className="mt-1 text-[15px] leading-relaxed">{assessment.feedback}</p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/80">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${assessment.score}%` }} />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => goTo(index + 1)} className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Next page</button>
                {assessment.verdict !== "excellent" ? (
                  <button type="button" onClick={() => { setAnswer(""); setStage("explainBack"); }} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold">Try again</button>
                ) : null}
                <button type="button" onClick={() => present(index, "self")} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold">Read again</button>
              </div>
            </>
          ) : null}

          {notice ? <p className="rounded-2xl bg-amber-50 px-3 py-2 text-sm text-amber-900">{notice}</p> : null}
          <button type="button" onClick={() => say(stage === "feedback" && assessment ? assessment.feedback : mode === "explain" && explanation ? explanation : page.text)} className="mt-auto inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100">
            <Volume2 className="h-3.5 w-3.5" /> Say it again
          </button>
        </section>
      </div>
    </div>
  );
}

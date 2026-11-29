"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { chooseVoice, loadVoices, speak, stopSpeaking } from "../voice";
import { UsageTracker } from "@/features/usage/usage-tracker";
import { ExerciseFigure, type Move } from "./exercise-figure";

interface Step {
  move: Move;
  title: string;
  /** Said once before the reps start. */
  say: string;
  /** Seconds per repetition (one loop of the animation). */
  period: number;
  reps: number;
  /** What to say on each rep instead of counting (e.g. "Breathe in"). */
  cue?: (rep: number) => string;
}

export const STEPS: Step[] = [
  { move: "reach", title: "Reach for the sky", say: "Stand up tall. Reach both arms up to the sky, and bring them down. Do it with me!", period: 3, reps: 5 },
  { move: "side", title: "Side bends", say: "Arms up high. Lean to one side, then the other, like a tree in the wind.", period: 4, reps: 4 },
  { move: "shoulders", title: "Shoulder rolls", say: "Roll your shoulders up, back and down. Nice and slow.", period: 2.5, reps: 6 },
  { move: "wrists", title: "Wrist circles", say: "Hold your hands up. Make circles with your wrists, like stirring a pot.", period: 2, reps: 8 },
  { move: "wristsBack", title: "Wrists, other way", say: "Now circle your wrists the other way round.", period: 2, reps: 8 },
  { move: "fingers", title: "Finger stars", say: "Make a tight fist, then open your fingers wide like stars!", period: 2, reps: 8 },
  { move: "shake", title: "Shake it out", say: "Now shake your hands loose. Wiggle wiggle wiggle!", period: 1, reps: 8 },
  { move: "march", title: "March on the spot", say: "March on the spot! Knees up high, swing your arms.", period: 1.2, reps: 12 },
  { move: "eyes", title: "Eye break", say: "Rest your eyes. Look far to one side, then the other, then blink.", period: 3, reps: 4 },
  {
    move: "breathe",
    title: "Deep breaths",
    say: "Last one. Big slow breaths with me.",
    period: 6,
    reps: 4,
    cue: () => "Breathe in… and out.",
  },
];

const WORDS = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
const TICK_MS = 100;

type Phase = "idle" | "intro" | "go" | "done";

/**
 * A follow-along movement break: an animated buddy shows each move while the
 * companion explains it and then counts the repetitions in rhythm.
 */
export function StretchBreak({ companionName, voice: savedVoice, gender }: { companionName: string; voice: string | null; gender: "female" | "male" }) {
  const [voice, setVoice] = useState<string | null>(savedVoice);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [elapsed, setElapsed] = useState(0); // ms into the reps of the current step
  const [paused, setPaused] = useState(false);
  const lastRepSpoken = useRef(-1);
  /** Milliseconds into the current step's reps (the source of truth for the timer). */
  const clock = useRef(0);

  useEffect(() => {
    void loadVoices().then((list) => setVoice(chooseVoice(list, savedVoice, "en", gender)?.name ?? savedVoice));
  }, [savedVoice, gender]);
  useEffect(() => () => stopSpeaking(), []);

  const step = STEPS[Math.min(index, STEPS.length - 1)];
  const stepMs = step.period * step.reps * 1000;
  const rep = Math.min(step.reps, Math.floor(elapsed / (step.period * 1000)) + 1);

  // Intro: say what to do, then start counting (or after 7 s if speech is unavailable).
  useEffect(() => {
    if (phase !== "intro" || paused) return;
    let started = false;
    const go = () => {
      if (started) return;
      started = true;
      lastRepSpoken.current = -1;
      clock.current = 0;
      setElapsed(0);
      setPhase("go");
    };
    const stop = speak(step.say, { voiceName: voice, onEnd: () => setTimeout(go, 400) });
    const fallback = setTimeout(go, 7000);
    return () => {
      clearTimeout(fallback);
      stop();
    };
  }, [phase, index, paused, step.say, voice]);

  // Reps: a clock that counts each rep aloud and moves on to the next step when done.
  // Latest values are read through a ref so the timer callback stays current.
  const live = useRef({ index, step, voice, companionName });
  useEffect(() => {
    live.current = { index, step, voice, companionName };
  });
  useEffect(() => {
    if (phase !== "go" || paused) return;
    const timer = setInterval(() => {
      const { index: i, step: s, voice: v, companionName: name } = live.current;
      const next = clock.current + TICK_MS;
      clock.current = next;
      setElapsed(next);
      if (next >= s.period * s.reps * 1000) {
        clearInterval(timer);
        if (i + 1 >= STEPS.length) {
          setPhase("done");
          void fetch("/api/kids/wellbeing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ routineDone: true }) }).catch(() => {});
          speak(`All done! Brilliant moving. ${name} is proud of you!`, { voiceName: v });
        } else {
          setIndex(i + 1);
          setPhase("intro");
        }
        return;
      }
      const r = Math.floor(next / (s.period * 1000)) + 1;
      if (r !== lastRepSpoken.current) {
        lastRepSpoken.current = r;
        speak(s.cue ? s.cue(r) : (WORDS[r - 1] ?? String(r)), { voiceName: v, rate: 1.1 });
      }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [phase, paused]);

  const start = () => {
    setIndex(0);
    clock.current = 0;
    setElapsed(0);
    setPaused(false);
    setPhase("intro");
  };
  const stop = () => {
    stopSpeaking();
    setPhase("idle");
    setPaused(false);
    setIndex(0);
    clock.current = 0;
    setElapsed(0);
  };
  const skip = () => {
    stopSpeaking();
    clock.current = stepMs - TICK_MS;
    setElapsed(clock.current);
    if (phase === "intro") {
      if (index + 1 >= STEPS.length) setPhase("done");
      else setIndex(index + 1);
    }
  };
  const togglePause = () => {
    if (!paused) stopSpeaking();
    setPaused((p) => !p);
  };

  const totalReps = STEPS.reduce((n, s) => n + s.reps, 0);
  const doneReps = STEPS.slice(0, index).reduce((n, s) => n + s.reps, 0) + (phase === "go" ? rep - 1 : 0);
  const minutes = Math.round(STEPS.reduce((n, s) => n + s.period * s.reps + 5, 0) / 60);

  // Time on this page is reported as "exercise" only while the routine runs.
  const exercising = (phase === "intro" || phase === "go") && !paused;
  const tracker = <UsageTracker key={exercising ? "exercise" : "idle"} module="move" detail={{ mode: exercising ? "exercise" : "idle" }} />;

  if (phase === "idle" || phase === "done") {
    const done = phase === "done";
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-10">
        {tracker}
        <ExerciseFigure move={done ? "breathe" : "reach"} period={done ? 6 : 3} />
        <h2 className="mt-3 text-2xl font-extrabold">{done ? "All done! Brilliant! 🏆" : "Move with me!"}</h2>
        <p className="mx-auto mt-2 max-w-md text-slate-600">
          {done
            ? "Your body, hands and eyes are refreshed. Ready to learn again?"
            : `${STEPS.length} easy moves in about ${minutes} minutes, including wrists and fingers. Watch the buddy, copy the moves, and ${companionName} will count with you.`}
        </p>
        <button type="button" onClick={start} className="mt-6 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 px-6 py-3 font-semibold text-white shadow-lg shadow-emerald-100">
          <Play className="h-5 w-5" /> {done ? "Do it again" : "Start"}
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 text-center shadow-sm sm:p-8">
      {tracker}
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
        Move {index + 1} of {STEPS.length}
      </p>
      <h2 className="mt-1 text-2xl font-extrabold">{step.title}</h2>

      <div className="mt-3 rounded-3xl bg-gradient-to-b from-emerald-50 to-sky-50 py-4">
        <ExerciseFigure move={step.move} period={step.period} paused={paused} />
      </div>

      <p className="mx-auto mt-4 max-w-md text-slate-600">{step.say}</p>

      <div className="mt-4 flex items-baseline justify-center gap-2">
        {phase === "intro" ? (
          <span className="text-lg font-semibold text-emerald-600">Get ready…</span>
        ) : (
          <>
            <span className="font-mono text-5xl font-bold tabular-nums text-emerald-600">{rep}</span>
            <span className="text-lg font-semibold text-slate-400">of {step.reps}</span>
          </>
        )}
      </div>
      {phase === "go" && step.cue ? <p className="mt-1 text-sm font-medium text-sky-600">{elapsed % (step.period * 1000) < (step.period * 1000) / 2 ? "Breathe in…" : "…and out"}</p> : null}

      <div className="mx-auto mt-5 h-2 max-w-md overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(doneReps / totalReps) * 100}%` }} />
      </div>

      <div className="mt-6 flex justify-center gap-3">
        <button type="button" onClick={togglePause} className="inline-flex items-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 font-semibold text-white">
          {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />} {paused ? "Resume" : "Pause"}
        </button>
        <button type="button" onClick={skip} className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-4 py-2.5 font-semibold">
          <SkipForward className="h-4 w-4" /> Skip
        </button>
        <button type="button" onClick={stop} className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-4 py-2.5 font-semibold">
          <RotateCcw className="h-4 w-4" /> Stop
        </button>
      </div>
    </div>
  );
}

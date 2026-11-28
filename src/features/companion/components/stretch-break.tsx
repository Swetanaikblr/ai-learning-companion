"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { chooseVoice, loadVoices, speak, stopSpeaking } from "../voice";

const STEPS = [
  { emoji: "🙆", title: "Reach for the sky", say: "Stand up tall and reach both arms up to the sky. Stretch like a tall tree!", seconds: 30 },
  { emoji: "🤸", title: "Side bends", say: "Hands on your hips. Lean slowly to the left, then to the right.", seconds: 40 },
  { emoji: "🌀", title: "Shoulder rolls", say: "Roll your shoulders backwards in big slow circles. Now forwards.", seconds: 30 },
  { emoji: "🦵", title: "March on the spot", say: "March on the spot! Lift your knees high, like a soldier.", seconds: 45 },
  { emoji: "🙇", title: "Touch your toes", say: "Bend down gently and try to touch your toes. Don't bounce, just breathe.", seconds: 30 },
  { emoji: "👀", title: "Eye break", say: "Look at something far away, out of a window if you can. Blink slowly ten times.", seconds: 30 },
  { emoji: "🧘", title: "Deep breaths", say: "Sit comfortably. Breathe in slowly through your nose, and out through your mouth.", seconds: 45 },
  { emoji: "💧", title: "Sip of water", say: "Great job! Have a sip of water. Your brain is ready to learn again.", seconds: 20 },
];

/** A ~5-minute guided stretch break; each step is read aloud by the companion. */
export function StretchBreak({ companionName, voice: savedVoice, gender }: { companionName: string; voice: string | null; gender: "female" | "male" }) {
  const [voice, setVoice] = useState<string | null>(savedVoice);
  useEffect(() => {
    void loadVoices().then((list) => setVoice(chooseVoice(list, savedVoice, "en", gender)?.name ?? savedVoice));
  }, [savedVoice, gender]);
  const [step, setStep] = useState(-1);
  const [left, setLeft] = useState(0);
  const [running, setRunning] = useState(false);
  const spokenRef = useRef(-1);
  const total = STEPS.reduce((n, s) => n + s.seconds, 0);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      setLeft((l) => {
        if (l > 1) return l - 1;
        setStep((s) => {
          const next = s + 1;
          if (next >= STEPS.length) {
            setRunning(false);
            return STEPS.length;
          }
          setLeft(STEPS[next].seconds);
          return next;
        });
        return 0;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [running]);

  useEffect(() => {
    if (step === spokenRef.current) return;
    spokenRef.current = step;
    if (step >= 0 && step < STEPS.length) speak(STEPS[step].say, { voiceName: voice });
    else if (step === STEPS.length) speak(`All done! Brilliant stretching. ${companionName} is proud of you.`, { voiceName: voice });
  }, [step, voice, companionName]);

  useEffect(() => () => stopSpeaking(), []);

  const start = () => {
    setStep(0);
    setLeft(STEPS[0].seconds);
    setRunning(true);
  };
  const current = step >= 0 && step < STEPS.length ? STEPS[step] : null;
  const done = step === STEPS.length;

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-10">
      {current ? (
        <>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Step {step + 1} of {STEPS.length}
          </p>
          <p className="mt-3 text-7xl" aria-hidden>{current.emoji}</p>
          <h2 className="mt-3 text-2xl font-extrabold">{current.title}</h2>
          <p className="mx-auto mt-2 max-w-md text-slate-600">{current.say}</p>
          <p className="mt-6 font-mono text-5xl font-bold tabular-nums text-emerald-600">{left}s</p>
          <div className="mx-auto mt-6 h-2 max-w-md overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${((step + (1 - left / current.seconds)) / STEPS.length) * 100}%` }} />
          </div>
          <div className="mt-6 flex justify-center gap-3">
            <button type="button" onClick={() => setRunning((r) => !r)} className="inline-flex items-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 font-semibold text-white">
              {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />} {running ? "Pause" : "Resume"}
            </button>
            <button
              type="button"
              onClick={() => {
                setRunning(false);
                setStep(-1);
                stopSpeaking();
              }}
              className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-5 py-2.5 font-semibold"
            >
              <RotateCcw className="h-4 w-4" /> Stop
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="text-7xl" aria-hidden>{done ? "🏆" : "🤸"}</p>
          <h2 className="mt-3 text-2xl font-extrabold">{done ? "All done! Brilliant!" : "Stretch break"}</h2>
          <p className="mx-auto mt-2 max-w-md text-slate-600">
            {done ? "Your body and brain are refreshed. Ready to learn again?" : `${STEPS.length} easy moves, about ${Math.round(total / 60)} minutes. ${companionName} will tell you what to do.`}
          </p>
          <button type="button" onClick={start} className="mt-6 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 px-6 py-3 font-semibold text-white shadow-lg shadow-emerald-100">
            <Play className="h-5 w-5" /> {done ? "Do it again" : "Start"}
          </button>
        </>
      )}
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { playAlarm } from "@/features/companion/sounds";
import { chooseVoice, loadVoices, speak, stopSpeaking, type VoiceGender } from "@/features/companion/voice";

interface NextExam {
  id: string;
  title: string;
  scheduledAt: string;
  minutes: number;
}
interface Companion {
  name: string;
  voice: string | null;
  gender: VoiceGender;
  language: string;
}

const POLL_MS = 60_000;
const RING_EVERY_MS = 12_000;
const SNOOZE_MS = 5 * 60_000;
/** Stop ringing on its own after this long (the exam still shows on the Tests page). */
const RING_FOR_MS = 3 * 3600_000;

/**
 * Rings an alarm in Kids mode when a scheduled exam is due, with a spoken
 * reminder to fetch the printed paper. Shows a small heads-up 10 minutes before.
 * Renders nothing outside a signed-in child session.
 */
export function ExamAlarm() {
  const pathname = usePathname();
  const router = useRouter();
  const [exam, setExam] = useState<NextExam | null>(null);
  const [companion, setCompanion] = useState<Companion | null>(null);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(0);
  const [snoozedUntil, setSnoozedUntil] = useState(0);
  const stopSound = useRef<(() => void) | null>(null);
  const spokenFor = useRef<string | null>(null);
  const onExamPage = pathname.startsWith("/kids/tests/");
  // Not on the profile picker (no child signed in there).
  const active = pathname !== "/kids";

  // Ask the server about the next exam now and then.
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    const load = async () => {
      const res = await fetch("/api/kids/tests/next", { cache: "no-store" }).catch(() => null);
      if (stopped || !res) return;
      if (res.status === 401) {
        stopped = true;
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as { exam: NextExam | null; now: string; companion: Companion };
      setExam(data.exam);
      setCompanion(data.companion);
      setOffset(new Date(data.now).getTime() - Date.now());
    };
    void load();
    const timer = setInterval(() => void (stopped ? undefined : load()), POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [active, pathname]);

  // A one-second clock (server-corrected).
  useEffect(() => {
    if (!exam) return;
    const timer = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(timer);
  }, [exam, offset]);

  const at = exam ? new Date(exam.scheduledAt).getTime() : 0;
  const due = Boolean(exam && now && now >= at && now < at + RING_FOR_MS);
  const ringing = due && !onExamPage && now >= snoozedUntil;
  const soon = Boolean(exam && now && !due && at - now <= 10 * 60_000 && at - now > 0 && !onExamPage);

  // Ring and speak while the alarm is up.
  useEffect(() => {
    if (!ringing || !exam) return;
    const ring = () => {
      stopSound.current?.();
      stopSound.current = playAlarm(5);
    };
    ring();
    const timer = setInterval(ring, RING_EVERY_MS);
    let cancelSpeech = () => {};
    if (spokenFor.current !== exam.id && companion) {
      spokenFor.current = exam.id;
      const say = `It's exam time! Your ${exam.title} test starts now. Please ask Mum or Dad for your question paper, and keep a pen ready. Tap the big button when you have it!`;
      const t = setTimeout(() => {
        void loadVoices().then((voices) => {
          cancelSpeech = speak(say, { voiceName: chooseVoice(voices, companion.voice, companion.language, companion.gender)?.name, lang: companion.language === "hi" ? "hi-IN" : "en-IN" });
        });
      }, 1800);
      return () => {
        clearTimeout(t);
        clearInterval(timer);
        stopSound.current?.();
        cancelSpeech();
      };
    }
    return () => {
      clearInterval(timer);
      stopSound.current?.();
    };
  }, [ringing, exam, companion]);

  if (!exam || !active) return null;

  if (soon) {
    const mins = Math.max(1, Math.ceil((at - now) / 60_000));
    return (
      <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
        <p className="rounded-full bg-amber-100 px-5 py-2.5 text-sm font-semibold text-amber-900 shadow-lg ring-1 ring-amber-200">
          ⏰ {exam.title} starts in {mins} minute{mins === 1 ? "" : "s"}. Get your pen ready!
        </p>
      </div>
    );
  }

  if (!ringing) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-indigo-950/70 p-4 backdrop-blur-sm" role="alertdialog" aria-modal="true" aria-labelledby="exam-alarm-title">
      <div className="w-full max-w-md rounded-[2rem] bg-white p-7 text-center shadow-2xl">
        <p className="animate-bounce text-6xl" aria-hidden>
          ⏰
        </p>
        <h2 id="exam-alarm-title" className="mt-3 text-2xl font-extrabold">
          It&apos;s exam time!
        </h2>
        <p className="mt-1 font-semibold text-indigo-700">{exam.title}</p>
        <p className="mt-3 text-slate-600">Ask Mum or Dad for your question paper. Keep a pen ready. You have {exam.minutes} minutes.</p>
        <div className="mt-6 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              stopSound.current?.();
              stopSpeaking();
              router.push(`/kids/tests/${exam.id}`);
            }}
            className="rounded-full bg-indigo-600 px-6 py-3.5 text-lg font-bold text-white shadow-md hover:bg-indigo-700"
          >
            I have my paper, let&apos;s go! 📝
          </button>
          <button
            type="button"
            onClick={() => {
              stopSound.current?.();
              stopSpeaking();
              setSnoozedUntil(Date.now() + offset + SNOOZE_MS);
            }}
            className="rounded-full px-6 py-2.5 text-sm font-semibold text-slate-500 hover:bg-slate-100"
          >
            Remind me in 5 minutes
          </button>
        </div>
      </div>
    </div>
  );
}

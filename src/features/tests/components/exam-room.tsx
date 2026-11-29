"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Camera, ImagePlus, X } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { playApplause, playBell } from "@/features/companion/sounds";
import { chooseVoice, loadVoices, speak, stopSpeaking, type VoiceGender } from "@/features/companion/voice";
import { UsageTracker } from "@/features/usage/usage-tracker";
import type { ExamView } from "../exam";

interface Props {
  initial: ExamView;
  childName: string;
  companionName: string;
  voice: string | null;
  voiceGender: VoiceGender;
  language: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
function clock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  return h ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}
const timeOf = (iso: string) => new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Shrinks a photo to at most 2000 px (still sharp enough for handwriting) as JPEG. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (blob) return blob;
  } catch {
    // Fall back to the original file below.
  }
  return file;
}

/** The child's exam: get the paper, the timer, photos of the answers, checking unclear words, and the marks. */
export function ExamRoom({ initial, childName, companionName, voice, voiceGender, language }: Props) {
  const [exam, setExam] = useState(initial);
  const [offset, setOffset] = useState(() => new Date(initial.now).getTime() - Date.now());
  const [now, setNow] = useState(() => new Date(initial.now).getTime());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceName, setVoiceName] = useState<string | null>(voice);
  const [other, setOther] = useState("");
  const examRef = useRef(exam);
  const warned = useRef(new Set<string>());
  const timeUpHandled = useRef(false);
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const lang = language === "hi" ? "hi-IN" : "en-IN";

  useEffect(() => {
    examRef.current = exam;
  }, [exam]);
  useEffect(() => {
    void loadVoices().then((list) => setVoiceName(chooseVoice(list, voice, language, voiceGender)?.name ?? voice));
    return () => stopSpeaking();
  }, [voice, language, voiceGender]);
  const say = useCallback((text: string) => speak(text, { voiceName, lang }), [voiceName, lang]);

  const apply = useCallback((next: ExamView) => {
    setExam(next);
    setOffset(new Date(next.now).getTime() - Date.now());
  }, []);

  const step = useCallback(
    async (body: Record<string, unknown>, message: string): Promise<ExamView | null> => {
      setBusy(message);
      setError(null);
      try {
        const res = await fetch(`/api/kids/tests/${examRef.current.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          apply(data as ExamView);
          return data as ExamView;
        }
        if (data.exam) apply(data.exam as ExamView);
        setError(data.error ?? "Something went wrong. Please try again.");
      } catch {
        setError("I couldn't reach the internet. Check the Wi-Fi and try again.");
      } finally {
        setBusy(null);
      }
      return null;
    },
    [apply],
  );

  // One-second clock; handles the warnings and the end of the exam.
  useEffect(() => {
    const timer = setInterval(() => {
      const t = Date.now() + offset;
      setNow(t);
      const e = examRef.current;
      if (e.stage !== "writing" || !e.timeUpAt) return;
      const left = new Date(e.timeUpAt).getTime() - t;
      for (const [key, ms, text] of [
        ["5", 5 * 60_000, "Five minutes left! Start checking your answers."],
        ["1", 60_000, "One minute left!"],
      ] as const) {
        if (left <= ms && left > ms - 5000 && !warned.current.has(key)) {
          warned.current.add(key);
          speak(text, { voiceName, lang });
        }
      }
      if (left <= 0 && !timeUpHandled.current) {
        timeUpHandled.current = true;
        playBell(3);
        setTimeout(() => speak(`Time's up! Pens down, ${childName}. Now take photos of your answer pages and send them to me within five minutes.`, { voiceName, lang }), 1500);
        void step({ action: "finish" }, "Time's up!");
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [offset, step, voiceName, lang, childName]);

  // Spoken prompts when the stage changes.
  const pending = useMemo(() => exam.questions.filter((q) => q.chosen === null), [exam.questions]);
  const current = pending[0] ?? null;
  const lastSpoken = useRef<string>("");
  useEffect(() => {
    const key = exam.stage === "checking" ? `checking:${current?.id}` : exam.stage;
    if (lastSpoken.current === key) return;
    lastSpoken.current = key;
    if (exam.stage === "writing" && exam.timeUpAt && new Date(exam.timeUpAt).getTime() - Date.now() > 60_000) {
      say(`Your timer has started! You have ${exam.minutes} minutes. Read each question carefully and do your best. I'll tell you when five minutes are left.`);
    } else if (exam.stage === "checking" && current) {
      const options = current.options.length > 1 ? `${current.options.slice(0, -1).join(", ")} or ${current.options.at(-1)}` : current.options[0];
      say(`In question ${current.position}, I couldn't read one word. Is it ${options}, or something else?`);
    } else if (exam.stage === "marked" && exam.result) {
      const pct = exam.totalMarks ? exam.result.score / exam.totalMarks : 0;
      if (pct >= 0.6) playApplause(2.4);
      setTimeout(() => say(`You scored ${exam.result!.score} out of ${exam.totalMarks}! ${exam.result!.overall}`), pct >= 0.6 ? 2200 : 300);
    }
  }, [exam.stage, exam.timeUpAt, exam.minutes, exam.result, exam.totalMarks, current, say]);


  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    for (const [i, file] of [...files].entries()) {
      setBusy(`Sending photo ${i + 1} of ${files.length}…`);
      try {
        const blob = await shrink(file);
        const res = await fetch(`/api/kids/tests/${exam.id}/photos`, { method: "POST", headers: { "Content-Type": blob.type || "image/jpeg" }, body: blob });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data.error ?? "That photo didn't send. Try again.");
          break;
        }
        apply(data as ExamView);
      } catch {
        setError("That photo didn't send. Check the Wi-Fi and try again.");
        break;
      }
    }
    setBusy(null);
    if (cameraInput.current) cameraInput.current.value = "";
    if (galleryInput.current) galleryInput.current.value = "";
  };

  const removePhoto = async (path: string) => {
    setBusy("Removing…");
    const res = await fetch(`/api/kids/tests/${exam.id}/photos?path=${encodeURIComponent(path)}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (res.ok) apply(data as ExamView);
    else setError(data.error ?? "Couldn't remove that photo.");
    setBusy(null);
  };

  const answer = async (chosen: string) => {
    if (!current || !chosen.trim()) return;
    setOther("");
    const next = await step({ action: "clarify", id: current.id, chosen }, "Got it!");
    // That was the last word: mark the paper.
    if (next?.stage === "marking") await step({ action: "mark" }, "Thank you! Marking your paper now… ✍️");
  };

  const timeUpAt = exam.timeUpAt ? new Date(exam.timeUpAt).getTime() : 0;
  const uploadBy = exam.uploadBy ? new Date(exam.uploadBy).getTime() : 0;
  const total = exam.minutes * 60_000;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <UsageTracker module="test" detail={{ mode: exam.stage }} />
      <header className="mb-5 flex items-center gap-3">
        {exam.stage === "writing" ? (
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-xl shadow-sm" aria-hidden>
            📝
          </span>
        ) : (
          <Link href="/kids/tests" onClick={() => stopSpeaking()} className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm hover:bg-slate-50" aria-label="Back to tests">
            <ArrowLeft className="h-5 w-5" />
          </Link>
        )}
        <div className="min-w-0">
          <h1 className="truncate text-xl font-extrabold sm:text-2xl">{exam.title}</h1>
          <p className="text-sm text-slate-500">
            {exam.totalMarks} marks · {exam.minutes} minutes
          </p>
        </div>
      </header>

      <section className="rounded-[2rem] bg-white p-6 shadow-sm sm:p-8">
        {exam.stage === "not_started" ? (
          now < new Date(exam.canStartAt).getTime() ? (
            <div className="text-center">
              <p className="text-5xl" aria-hidden>
                🗓️
              </p>
              <h2 className="mt-3 text-2xl font-extrabold">Your test is on {timeOf(exam.scheduledAt)}</h2>
              <p className="mt-2 text-slate-600">I&apos;ll ring an alarm when it&apos;s time. Revise your chapters till then!</p>
              <p className="mt-4 font-mono text-3xl font-bold tabular-nums text-indigo-700">{clock(new Date(exam.canStartAt).getTime() - now)}</p>
            </div>
          ) : (
            <div className="text-center">
              <p className="text-5xl" aria-hidden>
                📄
              </p>
              <h2 className="mt-3 text-2xl font-extrabold">Ready, {childName}?</h2>
              <p className="mt-2 text-slate-600">Get your question paper from Mum or Dad. When it&apos;s in front of you, start the timer.</p>
              <ul className="mx-auto mt-4 grid max-w-sm grid-cols-2 gap-2 text-left text-sm">
                {["✏️ Pen or pencil", "🧽 Eraser", "💧 Water", "🪑 A quiet table"].map((x) => (
                  <li key={x} className="rounded-2xl bg-slate-50 px-3 py-2 font-medium">
                    {x}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void step({ action: "start" }, "Starting your timer…")}
                className="mt-6 rounded-full bg-indigo-600 px-8 py-4 text-lg font-bold text-white shadow-md hover:bg-indigo-700 disabled:opacity-60"
              >
                I have my paper. Start the timer! ⏱️
              </button>
            </div>
          )
        ) : null}

        {exam.stage === "writing" ? (
          <div className="text-center">
            <TimerRing fraction={timeUpAt ? Math.max(0, timeUpAt - now) / total : 0} label={clock(timeUpAt - now)} urgent={timeUpAt - now <= 5 * 60_000} />
            <p className="mt-4 text-lg font-semibold">Write your answers on the paper. You&apos;ve got this! 💪</p>
            <p className="text-sm text-slate-500">When the time ends I&apos;ll ring the bell. Then you&apos;ll photograph your pages.</p>
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => {
                if (window.confirm("Finished early? You can't write more after this.")) void step({ action: "finish" }, "Well done!");
              }}
              className="mt-5 rounded-full bg-slate-100 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-200"
            >
              I&apos;ve finished ✅
            </button>
          </div>
        ) : null}

        {exam.stage === "uploading" ? (
          <div>
            <div className="text-center">
              <p className="text-5xl" aria-hidden>
                📸
              </p>
              <h2 className="mt-2 text-2xl font-extrabold">Pens down! Photograph your answers</h2>
              <p className="mt-1 text-slate-600">Take a photo of every page you wrote on, in order: page 1 first.</p>
              {now <= uploadBy ? (
                <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-amber-50 px-4 py-1.5 font-semibold text-amber-900">
                  Send within <span className="font-mono tabular-nums">{clock(uploadBy - now)}</span>
                </p>
              ) : (
                <p className="mt-3 inline-flex rounded-full bg-rose-50 px-4 py-1.5 text-sm font-semibold text-rose-800">The 5 minutes are over. Send your photos now!</p>
              )}
            </div>
            <ul className="mt-4 grid gap-1 rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">
              <li>☀️ Good light, no shadows on the page</li>
              <li>📄 Lay the page flat and fit the whole page in the photo</li>
              <li>🔍 Hold steady so the writing is sharp</li>
            </ul>
            <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void upload(e.target.files)} />
            <input ref={galleryInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void upload(e.target.files)} />
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button type="button" disabled={Boolean(busy)} onClick={() => cameraInput.current?.click()} className="inline-flex items-center gap-2 rounded-full bg-indigo-600 px-5 py-3 font-bold text-white hover:bg-indigo-700 disabled:opacity-60">
                <Camera className="h-5 w-5" /> Take a photo
              </button>
              <button type="button" disabled={Boolean(busy)} onClick={() => galleryInput.current?.click()} className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 font-bold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50 disabled:opacity-60">
                <ImagePlus className="h-5 w-5" /> Choose photos
              </button>
            </div>
            {exam.photos.length ? (
              <ol className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-4">
                {exam.photos.map((p, i) => (
                  <li key={p.path} className="relative overflow-hidden rounded-2xl bg-slate-100 ring-1 ring-slate-200">
                    {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from private storage */}
                    <img src={p.url} alt={`Page ${i + 1}`} className="aspect-[3/4] w-full object-cover" />
                    <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-xs font-bold">Page {i + 1}</span>
                    <button type="button" onClick={() => void removePhoto(p.path)} disabled={Boolean(busy)} className="absolute right-2 top-2 rounded-full bg-white/90 p-1 hover:bg-white" aria-label={`Remove page ${i + 1}`}>
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ol>
            ) : null}
            <div className="mt-6 text-center">
              <button
                type="button"
                disabled={!exam.photos.length || Boolean(busy)}
                onClick={() => void step({ action: "submit" }, "Reading your handwriting… this takes about half a minute 🔍")}
                className="rounded-full bg-emerald-600 px-8 py-3.5 text-lg font-bold text-white shadow-md hover:bg-emerald-700 disabled:opacity-50"
              >
                Send my paper ({exam.photos.length} page{exam.photos.length === 1 ? "" : "s"})
              </button>
            </div>
          </div>
        ) : null}

        {exam.stage === "reading" && !busy ? (
          <div className="text-center">
            <p className="text-5xl" aria-hidden>
              🔍
            </p>
            <h2 className="mt-2 text-2xl font-extrabold">Your paper is sent</h2>
            <p className="mt-1 text-slate-600">I still need to read your handwriting.</p>
            <button type="button" onClick={() => void step({ action: "submit" }, "Reading your handwriting… this takes about half a minute 🔍")} className="mt-5 rounded-full bg-indigo-600 px-6 py-3 font-bold text-white hover:bg-indigo-700">
              Read my paper
            </button>
          </div>
        ) : null}

        {exam.stage === "checking" && current ? (
          <div className="text-center">
            <p className="text-sm font-semibold text-indigo-700">
              Word {exam.questions.length - pending.length + 1} of {exam.questions.length}
            </p>
            <h2 className="mt-1 text-2xl font-extrabold">Help me read this word 🧐</h2>
            <p className="mt-3 text-slate-500">In question {current.position}, you wrote:</p>
            <p className="mx-auto mt-2 max-w-xl rounded-2xl bg-slate-50 px-4 py-3 text-lg">&ldquo;{current.context}&rdquo;</p>
            <p className="mt-4 font-semibold">What is the missing word?</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {current.options.map((o) => (
                <button key={o} type="button" disabled={Boolean(busy)} onClick={() => void answer(o)} className="rounded-full bg-indigo-600 px-6 py-3 text-lg font-bold text-white hover:bg-indigo-700 disabled:opacity-60">
                  {o}
                </button>
              ))}
            </div>
            <form
              className="mx-auto mt-4 flex max-w-sm gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void answer(other);
              }}
            >
              <input value={other} onChange={(e) => setOther(e.target.value)} maxLength={60} placeholder="Something else? Type it" className="flex-1 rounded-full border border-slate-200 px-4 py-2.5" aria-label="Type the word" />
              <button type="submit" disabled={!other.trim() || Boolean(busy)} className="rounded-full bg-slate-800 px-4 py-2.5 font-semibold text-white disabled:opacity-40">
                OK
              </button>
            </form>
            {exam.photos.length ? (
              <p className="mt-4 text-sm text-slate-500">
                Look at your paper:{" "}
                {exam.photos.map((p, i) => (
                  <a key={p.path} href={p.url} target="_blank" rel="noreferrer" className="mx-1 font-semibold text-indigo-700 underline">
                    page {i + 1}
                  </a>
                ))}
              </p>
            ) : null}
          </div>
        ) : null}

        {exam.stage === "marking" && !busy ? (
          <div className="text-center">
            <p className="text-5xl" aria-hidden>
              ✍️
            </p>
            <h2 className="mt-2 text-2xl font-extrabold">Ready to mark</h2>
            <button type="button" onClick={() => void step({ action: "mark" }, "Marking your paper… ✍️")} className="mt-5 rounded-full bg-indigo-600 px-6 py-3 font-bold text-white hover:bg-indigo-700">
              Mark my paper
            </button>
          </div>
        ) : null}

        {exam.stage === "marked" && exam.result ? <Result exam={exam} companionName={companionName} /> : null}

        {busy ? (
          <p className="mt-6 flex items-center justify-center gap-2 font-semibold text-indigo-700" role="status">
            <Spinner className="h-5 w-5" /> {busy}
          </p>
        ) : null}
        {error ? (
          <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-center text-sm font-medium text-rose-800" role="alert">
            {error}
          </p>
        ) : null}
      </section>
    </div>
  );
}

function TimerRing({ fraction, label, urgent }: { fraction: number; label: string; urgent: boolean }) {
  const r = 88;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto h-56 w-56" role="timer" aria-label={`${label} left`}>
      <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90">
        <circle cx="100" cy="100" r={r} fill="none" stroke="#eef1fb" strokeWidth="14" />
        <circle cx="100" cy="100" r={r} fill="none" stroke={urgent ? "#f59e0b" : "#4f46e5"} strokeWidth="14" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, fraction))} className="transition-[stroke-dashoffset] duration-1000 ease-linear" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`font-mono text-5xl font-bold tabular-nums ${urgent ? "text-amber-600" : "text-slate-900"}`}>{label}</span>
        <span className="text-sm text-slate-500">left</span>
      </div>
    </div>
  );
}

function Result({ exam, companionName }: { exam: ExamView; companionName: string }) {
  const result = exam.result!;
  const pct = exam.totalMarks ? Math.round((result.score / exam.totalMarks) * 100) : 0;
  return (
    <div>
      <div className="text-center">
        <p className="text-5xl" aria-hidden>
          {pct >= 80 ? "🏆" : pct >= 60 ? "🌟" : pct >= 40 ? "👍" : "💪"}
        </p>
        <p className="mt-2 text-sm font-semibold text-slate-500">Your score</p>
        <p className="text-5xl font-extrabold tabular-nums">
          {result.score}
          <span className="text-2xl text-slate-400"> / {exam.totalMarks}</span>
        </p>
        <p className="mt-1 font-semibold text-indigo-700">{pct}%</p>
        {result.overall ? (
          <p className="mx-auto mt-4 max-w-xl rounded-2xl bg-indigo-50 px-4 py-3 text-left text-indigo-950">
            <span className="font-bold">{companionName}:</span> {result.overall}
          </p>
        ) : null}
        {exam.late ? <p className="mt-2 text-xs text-slate-500">Your photos came in a little after the 5 minutes. That&apos;s OK this time!</p> : null}
      </div>
      <ol className="mt-6 flex flex-col gap-3">
        {result.answers.map((a) => {
          const tone = a.marks >= a.max ? "bg-emerald-50 ring-emerald-100" : a.marks > 0 ? "bg-sky-50 ring-sky-100" : "bg-amber-50 ring-amber-100";
          return (
            <li key={a.position} className={`rounded-2xl p-4 ring-1 ${tone}`}>
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold">
                  Q{a.position}. {a.prompt}
                </p>
                <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-sm font-bold tabular-nums">
                  {a.marks}/{a.max}
                </span>
              </div>
              {a.answer ? <p className="mt-1 text-sm text-slate-600">You wrote: {a.answer}</p> : null}
              {a.feedback ? <p className="mt-1 text-sm">{a.feedback}</p> : null}
            </li>
          );
        })}
      </ol>
      <div className="mt-6 flex justify-center gap-2">
        <Link href="/kids/home" className="rounded-full bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white">
          Home
        </Link>
        <Link href="/kids/study" className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-indigo-700 ring-1 ring-indigo-200">
          Revise chapters
        </Link>
      </div>
    </div>
  );
}

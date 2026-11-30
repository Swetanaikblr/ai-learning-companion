"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { playBeep } from "@/features/companion/sounds";

interface Settings {
  childId: string;
  exerciseEvery: number | null;
  waterEvery: number | null;
  sound: boolean;
  moveApp: boolean;
  /** Rest time: quiet hours or today's screen time used up. */
  locked?: boolean;
}
type Kind = "water" | "exercise";

const TICK_SECONDS = 15;
const SNOOZE_SECONDS = 5 * 60;
/** Pages with their own breaks or that shouldn't be interrupted. */
const QUIET = [/^\/kids\/tests\/./, /^\/kids\/study\/./, /^\/kids\/move/];

/**
 * Exercise and drink-water pop-ups in Kids mode, after the intervals a parent
 * set (minutes of time actually spent in the app). Water asks how many glasses
 * the child drank, for the parent dashboard.
 */
export function BreakReminders() {
  const pathname = usePathname();
  const router = useRouter();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [showing, setShowing] = useState<Kind | null>(null);
  const [saving, setSaving] = useState(false);
  const pathRef = useRef(pathname);
  const showingRef = useRef<Kind | null>(null);

  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);
  useEffect(() => {
    showingRef.current = showing;
  }, [showing]);

  // Settings for the signed-in child (none on the profile picker), checked again every minute:
  // when rest time starts (quiet hours, or screen time used up) the child goes to the rest screen.
  useEffect(() => {
    if (pathname === "/kids") return;
    let stop = false;
    const load = () =>
      void fetch("/api/kids/reminders", { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<Settings>) : null))
        .then((s) => {
          if (stop || !s) return;
          setSettings(s);
          const path = pathRef.current;
          if (s.locked && path !== "/kids/home" && !path.startsWith("/kids/tests")) router.replace("/kids/home");
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [pathname, router]);

  // Count active minutes; pop up when an interval is reached.
  useEffect(() => {
    if (!settings || settings.locked || (!settings.waterEvery && !settings.exerciseEvery)) return;
    const key = `alc-breaks-${settings.childId}`;
    const read = (): Record<Kind, number> => {
      try {
        return { water: 0, exercise: 0, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
      } catch {
        return { water: 0, exercise: 0 };
      }
    };
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible" || showingRef.current) return;
      const path = pathRef.current;
      const t = read();
      // Doing the Move routine counts as exercise.
      if (path.startsWith("/kids/move")) t.exercise = 0;
      if (QUIET.some((re) => re.test(path))) return localStorage.setItem(key, JSON.stringify(t));
      t.water += TICK_SECONDS;
      t.exercise += TICK_SECONDS;
      localStorage.setItem(key, JSON.stringify(t));
      const due: Kind | null = settings.waterEvery && t.water >= settings.waterEvery * 60 ? "water" : settings.exerciseEvery && t.exercise >= settings.exerciseEvery * 60 ? "exercise" : null;
      if (due) {
        setShowing(due);
        if (settings.sound) playBeep();
      }
    }, TICK_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [settings]);

  if (!settings || !showing) return null;
  const key = `alc-breaks-${settings.childId}`;
  const reset = (kind: Kind, seconds = 0) => {
    try {
      const t = { water: 0, exercise: 0, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
      t[kind] = seconds;
      localStorage.setItem(key, JSON.stringify(t));
    } catch {
      // storage unavailable
    }
    setShowing(null);
  };
  const snooze = (kind: Kind) => {
    const every = (kind === "water" ? settings.waterEvery : settings.exerciseEvery) ?? 30;
    reset(kind, Math.max(0, every * 60 - SNOOZE_SECONDS));
  };

  const drank = async (glasses: number) => {
    setSaving(true);
    try {
      const today = await fetch("/api/kids/wellbeing", { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<{ glasses: number }>) : { glasses: 0 }));
      await fetch("/api/kids/wellbeing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ glasses: Math.min(20, today.glasses + glasses), waterBreak: true }) });
    } catch {
      // the next reminder will ask again
    } finally {
      setSaving(false);
      reset("water");
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" role="alertdialog" aria-modal="true" aria-labelledby="break-title">
      <div className="w-full max-w-sm rounded-[2rem] bg-white p-6 text-center shadow-2xl">
        {showing === "water" ? (
          <>
            <p className="animate-bounce text-6xl" aria-hidden>
              💧
            </p>
            <h2 id="break-title" className="mt-2 text-2xl font-extrabold">
              Water break!
            </h2>
            <p className="mt-1 text-slate-600">Go and drink some water. How many glasses did you drink?</p>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[1, 2, 3].map((n) => (
                <button key={n} type="button" disabled={saving} onClick={() => void drank(n)} className="rounded-2xl bg-sky-50 py-3 text-lg font-bold text-sky-800 ring-1 ring-sky-200 hover:bg-sky-100 disabled:opacity-60">
                  {"🥛".repeat(n)}
                  <span className="block text-sm">
                    {n} glass{n === 1 ? "" : "es"}
                  </span>
                </button>
              ))}
            </div>
            <button type="button" disabled={saving} onClick={() => snooze("water")} className="mt-3 rounded-full px-5 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100">
              Not now
            </button>
          </>
        ) : (
          <>
            <p className="animate-bounce text-6xl" aria-hidden>
              🤸
            </p>
            <h2 id="break-title" className="mt-2 text-2xl font-extrabold">
              Time to move!
            </h2>
            <p className="mt-1 text-slate-600">{settings.moveApp ? "Let's do a quick stretch break together." : "Stand up, stretch your arms high, roll your shoulders and shake your hands for one minute."}</p>
            <div className="mt-4 flex flex-col gap-2">
              {settings.moveApp ? (
                <button
                  type="button"
                  onClick={() => {
                    reset("exercise");
                    router.push("/kids/move");
                  }}
                  className="rounded-full bg-emerald-600 px-6 py-3 text-lg font-bold text-white hover:bg-emerald-700"
                >
                  Let&apos;s move! 🤸
                </button>
              ) : (
                <button type="button" onClick={() => reset("exercise")} className="rounded-full bg-emerald-600 px-6 py-3 text-lg font-bold text-white hover:bg-emerald-700">
                  I did it! ✅
                </button>
              )}
              <button type="button" onClick={() => snooze("exercise")} className="rounded-full px-5 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100">
                Not now
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

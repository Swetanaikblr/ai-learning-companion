"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, RotateCcw, Timer } from "lucide-react";
import { playApplause, playBell } from "@/features/companion/sounds";
import { UsageTracker } from "@/features/usage/usage-tracker";
import { cn } from "@/lib/utils/cn";

const THEMES = {
  animals: { label: "Animals", icons: ["🐶", "🐱", "🦁", "🐼", "🐸", "🐵", "🦊", "🐯", "🐨", "🐷"] },
  fruits: { label: "Fruits", icons: ["🍎", "🍌", "🍇", "🍓", "🍉", "🍍", "🥭", "🍒", "🍑", "🥝"] },
  space: { label: "Space", icons: ["🚀", "🌙", "⭐", "🪐", "☄️", "🛸", "🌍", "☀️", "👩‍🚀", "🔭"] },
} as const;
type ThemeKey = keyof typeof THEMES;
const LEVELS = [
  { key: "easy", label: "Easy", pairs: 6, cols: "grid-cols-4" },
  { key: "medium", label: "Medium", pairs: 8, cols: "grid-cols-4" },
  { key: "hard", label: "Hard", pairs: 10, cols: "grid-cols-5" },
] as const;
type LevelKey = (typeof LEVELS)[number]["key"];

interface Card {
  id: number;
  icon: string;
}

function deal(theme: ThemeKey, pairs: number): Card[] {
  const icons = THEMES[theme].icons.slice(0, pairs);
  const cards = [...icons, ...icons].map((icon, id) => ({ id, icon }));
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

const HEARTBEAT_SECONDS = 30;
const noSubscribe = () => () => {};
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Memory match: flip two cards, find the pairs. Game time is counted on the server and locks when it runs out. */
export function MemoryMatch({ remainingSeconds, minutes, lockMinutes, timeZone }: { remainingSeconds: number; minutes: number; lockMinutes: number; timeZone: string }) {
  const [theme, setTheme] = useState<ThemeKey>("animals");
  const [level, setLevel] = useState<LevelKey>("easy");
  // Dealt when the child taps Play (shuffling is random, so it happens in the browser).
  const [cards, setCards] = useState<Card[]>([]);
  const [open, setOpen] = useState<number[]>([]);
  const [matched, setMatched] = useState<Set<string>>(new Set());
  const [moves, setMoves] = useState(0);
  const [seconds, setSeconds] = useState(0);
  // Best scores are kept on this device.
  const savedBest = useSyncExternalStore(noSubscribe, () => localStorage.getItem("alc-memory-best") ?? "{}", () => "{}");
  const [newBest, setBest] = useState<Record<string, number>>({});
  const best = useMemo(() => {
    try {
      return { ...(JSON.parse(savedBest) as Record<string, number>), ...newBest };
    } catch {
      return newBest;
    }
  }, [savedBest, newBest]);
  const [left, setLeft] = useState(remainingSeconds);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const unsent = useRef(0);
  const won = matched.size === cards.length / 2 && cards.length > 0;
  const levelInfo = LEVELS.find((l) => l.key === level)!;

  const report = useCallback(async () => {
    const send = Math.min(60, Math.round(unsent.current));
    unsent.current = 0;
    const res = await fetch("/api/kids/game", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seconds: send }) }).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { locked: boolean; lockedUntil: string | null; remainingSeconds: number };
    setLeft(data.remainingSeconds);
    if (data.locked) {
      setLockedUntil(data.lockedUntil);
      playBell(2);
    }
  }, []);

  const playing = cards.length > 0;
  // A one-second clock while a game is on screen; play time is reported every 30 s.
  useEffect(() => {
    if (lockedUntil || !playing) return;
    const tick = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      unsent.current += 1;
      setLeft((l) => Math.max(0, l - 1));
      setSeconds((s) => s + 1);
    }, 1000);
    const beat = setInterval(() => void report(), HEARTBEAT_SECONDS * 1000);
    return () => {
      clearInterval(tick);
      clearInterval(beat);
    };
  }, [lockedUntil, report, playing]);

  // When the local clock reaches zero, confirm with the server straight away.
  useEffect(() => {
    if (left === 0 && !lockedUntil) void report();
  }, [left, lockedUntil, report]);

  // Count the last few seconds when leaving.
  useEffect(() => {
    const flush = () => {
      if (unsent.current >= 1) navigator.sendBeacon?.("/api/kids/game", new Blob([JSON.stringify({ seconds: Math.min(60, Math.round(unsent.current)) })], { type: "application/json" }));
      unsent.current = 0;
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  const newGame = (t = theme, l = level) => {
    setCards(deal(t, LEVELS.find((x) => x.key === l)!.pairs));
    setOpen([]);
    setMatched(new Set());
    setMoves(0);
    setSeconds(0);
  };

  const flip = (i: number) => {
    if (open.length === 2 || open.includes(i) || matched.has(cards[i].icon) || won) return;
    const next = [...open, i];
    setOpen(next);
    if (next.length < 2) return;
    setMoves((m) => m + 1);
    const [a, b] = next;
    if (cards[a].icon === cards[b].icon) {
      const done = new Set(matched).add(cards[a].icon);
      setMatched(done);
      setOpen([]);
      if (done.size === cards.length / 2) {
        playApplause(2);
        const key = `${level}`;
        const score = moves + 1;
        if (!best[key] || score < best[key]) {
          const updated = { ...best, [key]: score };
          setBest(updated);
          localStorage.setItem("alc-memory-best", JSON.stringify(updated));
        }
      }
    } else {
      setTimeout(() => setOpen([]), 850);
    }
  };

  const stars = moves <= levelInfo.pairs + 2 ? 3 : moves <= levelInfo.pairs * 1.6 ? 2 : 1;
  const opensAt = lockedUntil ? new Date(lockedUntil).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone }) : "";

  return (
    <div className="mx-auto w-full max-w-3xl">
      <UsageTracker module="game" />
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/kids/home" className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm hover:bg-slate-50" aria-label="Back to home">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="mr-auto">
          <h1 className="text-2xl font-extrabold">Memory Match 🎮</h1>
          <p className="text-sm text-slate-500">Flip two cards. Find all the pairs in as few moves as you can!</p>
        </div>
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold tabular-nums", left <= 120 ? "bg-amber-100 text-amber-900" : "bg-white text-slate-700 shadow-sm")} title={`You can play for ${minutes} minutes, then games rest for ${lockMinutes >= 60 ? `${lockMinutes / 60} hours` : `${lockMinutes} minutes`}.`}>
          <Timer className="h-4 w-4" /> {mmss(left)} game time left
        </span>
      </header>

      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm">
        {LEVELS.map((l) => (
          <button key={l.key} type="button" onClick={() => (setLevel(l.key), playing && newGame(theme, l.key))} className={cn("rounded-full px-3 py-1.5 text-sm font-semibold", level === l.key ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200")}>
            {l.label}
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden />
        {(Object.keys(THEMES) as ThemeKey[]).map((t) => (
          <button key={t} type="button" onClick={() => (setTheme(t), playing && newGame(t, level))} className={cn("rounded-full px-3 py-1.5 text-sm font-semibold", theme === t ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200")}>
            {THEMES[t].icons[0]} {THEMES[t].label}
          </button>
        ))}
        <span className="ml-auto text-sm text-slate-500 tabular-nums">
          Moves: <b className="text-slate-800">{moves}</b> · {mmss(seconds)}
          {best[level] ? ` · Best: ${best[level]}` : ""}
        </span>
      </div>

      <div className="relative">
        {!playing && !lockedUntil ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-3xl bg-white py-16 text-center shadow-sm">
            <p className="text-6xl" aria-hidden>
              {THEMES[theme].icons.slice(0, 3).join("")}
            </p>
            <p className="text-lg font-bold">
              {levelInfo.label} · {THEMES[theme].label} · {levelInfo.pairs} pairs
            </p>
            <button type="button" onClick={() => newGame()} className="rounded-full bg-indigo-600 px-8 py-3 text-lg font-bold text-white shadow-md hover:bg-indigo-700">
              ▶ Play
            </button>
          </div>
        ) : null}
        <div className={cn("grid gap-2 sm:gap-3", levelInfo.cols)}>
          {cards.map((card, i) => {
            const shown = open.includes(i) || matched.has(card.icon);
            return (
              <button
                key={`${card.id}-${i}`}
                type="button"
                onClick={() => flip(i)}
                aria-label={shown ? card.icon : "Hidden card"}
                className="aspect-square [perspective:600px]"
                disabled={Boolean(lockedUntil)}
              >
                <span className={cn("relative block h-full w-full rounded-2xl transition-transform duration-300 [transform-style:preserve-3d]", shown && "[transform:rotateY(180deg)]")}>
                  <span className="absolute inset-0 flex items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-500 text-3xl text-white/80 shadow-md [backface-visibility:hidden]">?</span>
                  <span className={cn("absolute inset-0 flex items-center justify-center rounded-2xl bg-white text-4xl shadow-md [backface-visibility:hidden] [transform:rotateY(180deg)] sm:text-5xl", matched.has(card.icon) && "ring-4 ring-emerald-300")}>{card.icon}</span>
                </span>
              </button>
            );
          })}
        </div>

        {won && !lockedUntil ? (
          <div className="absolute inset-0 flex items-center justify-center rounded-3xl bg-white/80 backdrop-blur-sm">
            <div className="text-center">
              <p className="text-5xl">{"⭐".repeat(stars)}</p>
              <p className="mt-2 text-2xl font-extrabold">You found them all!</p>
              <p className="text-slate-600">
                {moves} moves in {mmss(seconds)}
              </p>
              <button type="button" onClick={() => newGame()} className="mt-4 inline-flex items-center gap-2 rounded-full bg-indigo-600 px-5 py-2.5 font-bold text-white">
                <RotateCcw className="h-4 w-4" /> Play again
              </button>
            </div>
          </div>
        ) : null}

        {lockedUntil ? (
          <div className="absolute inset-0 flex items-center justify-center rounded-3xl bg-indigo-950/80 p-4 backdrop-blur-sm">
            <div className="max-w-sm rounded-3xl bg-white p-6 text-center shadow-xl">
              <p className="text-5xl" aria-hidden>
                ⏰
              </p>
              <p className="mt-2 text-2xl font-extrabold">Game time&apos;s up!</p>
              <p className="mt-1 text-slate-600">Great playing! Games open again at {opensAt}. Time for something else.</p>
              <Link href="/kids/home" className="mt-4 inline-flex rounded-full bg-indigo-600 px-5 py-2.5 font-bold text-white">
                Back to home
              </Link>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

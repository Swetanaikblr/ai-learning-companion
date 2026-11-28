"use client";

import { useEffect, useState, useTransition } from "react";
import { ArrowLeft, Delete } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { enterPin } from "../actions";

interface Kid {
  id: string;
  name: string;
  avatar: string;
  hasPin: boolean;
  locked: boolean;
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function ProfilePicker({ kids }: { kids: Kid[] }) {
  const [selected, setSelected] = useState<Kid | null>(kids.length === 1 && kids[0].hasPin ? kids[0] : null);

  if (!selected) {
    return (
      <div className="flex flex-col items-center gap-8">
        <h1 className="text-center text-3xl font-bold tracking-tight sm:text-4xl">Who&apos;s learning today?</h1>
        <ul className="flex flex-wrap justify-center gap-6">
          {kids.map((kid) => (
            <li key={kid.id}>
              <button
                type="button"
                onClick={() => kid.hasPin && setSelected(kid)}
                disabled={!kid.hasPin}
                className="group flex w-36 flex-col items-center gap-3 rounded-3xl p-4 transition-transform hover:scale-105 focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-amber-400 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:scale-100"
              >
                <span className="flex h-28 w-28 items-center justify-center rounded-[2rem] bg-white text-6xl shadow-lg ring-4 ring-white/70 dark:bg-slate-800 dark:ring-slate-700" aria-hidden>
                  {kid.avatar}
                </span>
                <span className="text-xl font-bold">{kid.name}</span>
                {!kid.hasPin ? <span className="text-xs text-muted-foreground">Ask a parent to set your PIN</span> : null}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return <PinPad kid={selected} onBack={kids.length > 1 ? () => setSelected(null) : undefined} />;
}

function PinPad({ kid, onBack }: { kid: Kid; onBack?: () => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string>();
  const [locked, setLocked] = useState(kid.locked);
  const [shake, setShake] = useState(false);
  const [pending, startTransition] = useTransition();

  const submit = (value: string) => {
    startTransition(async () => {
      const result = await enterPin({ childId: kid.id, pin: value });
      // Success redirects; a returned value means it failed.
      if (result) {
        setError(result.error);
        setLocked(Boolean(result.locked));
        setPin("");
        setShake(true);
        setTimeout(() => setShake(false), 500);
      }
    });
  };

  const press = (digit: string) => {
    if (pending || locked || pin.length >= 6) return;
    setError(undefined);
    setPin((p) => p + digit);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") setPin((p) => p.slice(0, -1));
      else if (e.key === "Enter" && pin.length >= 4) submit(pin);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="flex flex-col items-center gap-6">
      {onBack ? (
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 self-start rounded-full px-3 py-1 text-sm font-medium text-muted-foreground hover:bg-white/60 dark:hover:bg-slate-800">
          <ArrowLeft className="h-4 w-4" /> Not {kid.name}?
        </button>
      ) : null}
      <span className="flex h-24 w-24 items-center justify-center rounded-[2rem] bg-white text-5xl shadow-lg dark:bg-slate-800" aria-hidden>
        {kid.avatar}
      </span>
      <h1 className="text-2xl font-bold">Hi {kid.name}! Enter your PIN</h1>

      <div className={cn("flex gap-3", shake && "animate-[shake_0.4s_ease-in-out]")} aria-live="polite" aria-label={`${pin.length} digits entered`}>
        {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
          <span key={i} className={cn("h-4 w-4 rounded-full border-2 border-slate-400 transition-colors", i < pin.length && "border-brand-600 bg-brand-600")} />
        ))}
      </div>

      <p className="min-h-6 text-center text-sm font-medium text-red-600 dark:text-red-400" role="alert">{error}</p>

      <div className="grid grid-cols-3 gap-3" aria-label="PIN keypad">
        {KEYS.map((k) => (
          <PadKey key={k} onClick={() => press(k)} disabled={pending || locked}>{k}</PadKey>
        ))}
        <PadKey onClick={() => setPin((p) => p.slice(0, -1))} disabled={pending || !pin} label="Delete last digit">
          <Delete className="h-6 w-6" />
        </PadKey>
        <PadKey onClick={() => press("0")} disabled={pending || locked}>0</PadKey>
        <PadKey onClick={() => submit(pin)} disabled={pending || locked || pin.length < 4} label="Go" className="bg-brand-600 text-white hover:bg-brand-700 dark:bg-brand-600">
          {pending ? "…" : "Go"}
        </PadKey>
      </div>
    </div>
  );
}

function PadKey({ children, onClick, disabled, label, className }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; label?: string; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn(
        "flex h-16 w-16 items-center justify-center rounded-2xl bg-white text-2xl font-bold shadow-md transition-transform active:scale-95 disabled:opacity-40 sm:h-20 sm:w-20 dark:bg-slate-800",
        className,
      )}
    >
      {children}
    </button>
  );
}

"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export interface SetupStep {
  key: string;
  label: string;
  hint: string;
  href: string;
  done: boolean;
}

const KEY = "alc-getting-started-hidden";
const EVENT = "alc-guide-change";
const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
};

/** Guided onboarding for parents: the first things to set up, ticked off from real data. */
export function GettingStarted({ steps }: { steps: SetupStep[] }) {
  const hidden = useSyncExternalStore(subscribe, () => localStorage.getItem(KEY) === "1", () => false);
  const done = steps.filter((s) => s.done).length;
  if (hidden || done === steps.length) return null;
  const next = steps.find((s) => !s.done);
  return (
    <section data-tour="checklist" aria-label="Getting started" className="relative mb-6 rounded-2xl border border-brand-200 bg-brand-50/50 p-5 dark:border-brand-900 dark:bg-brand-950/20">
      <button
        type="button"
        onClick={() => {
          localStorage.setItem(KEY, "1");
          window.dispatchEvent(new Event(EVENT));
        }}
        className="absolute right-3 top-3 rounded-full p-1.5 text-muted-foreground hover:bg-muted"
        aria-label="Hide getting started"
      >
        <X className="h-4 w-4" />
      </button>
      <div className="flex flex-wrap items-center gap-3 pr-8">
        <h2 className="font-semibold">🚀 Getting started</h2>
        <span className="text-sm text-muted-foreground">
          {done} of {steps.length} done
        </span>
        <span className="h-2 w-32 overflow-hidden rounded-full bg-muted" aria-hidden>
          <span className="block h-full rounded-full bg-brand-600" style={{ width: `${(done / steps.length) * 100}%` }} />
        </span>
      </div>
      <ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s) => (
          <li key={s.key}>
            <Link href={s.href} className={cn("flex items-start gap-3 rounded-xl border px-3 py-2.5 text-sm transition-colors", s.done ? "border-transparent bg-transparent text-muted-foreground" : s === next ? "border-brand-400 bg-surface shadow-sm" : "border-border bg-surface hover:bg-muted")}>
              <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border", s.done ? "border-emerald-500 bg-emerald-500 text-white" : "border-muted-foreground/40")}>
                {s.done ? <Check className="h-3.5 w-3.5" /> : null}
              </span>
              <span>
                <span className={cn("block font-medium", s.done && "line-through")}>{s.label}</span>
                {!s.done ? <span className="block text-xs text-muted-foreground">{s.hint}</span> : null}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

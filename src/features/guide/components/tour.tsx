"use client";

import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils/cn";

export interface TourStep {
  /** Matches an element's data-tour attribute. */
  target: string;
  title: string;
  body: string;
}

const START_EVENT = "alc-start-tour";

/** Starts the tour on this page again (e.g. from a "Take the tour" button). */
export function startTour(id: string) {
  window.dispatchEvent(new CustomEvent(START_EVENT, { detail: id }));
}

/**
 * An interactive tour: highlights one part of the page at a time with a short
 * explanation and Next / Back / Skip. Runs once by itself (remembered on this
 * device) and can be started again with startTour(id). Steps whose element
 * isn't on the page are skipped.
 */
export function Tour({ id, steps, kid = false, autoStart = true }: { id: string; steps: TourStep[]; kid?: boolean; autoStart?: boolean }) {
  const [index, setIndex] = useState<number | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const storageKey = `alc-tour-${id}`;
  const present = useCallback(
    () =>
      steps.filter((s) => {
        const el = document.querySelector(`[data-tour="${s.target}"]`);
        const r = el?.getBoundingClientRect();
        return Boolean(r && r.width > 0 && r.height > 0);
      }),
    [steps],
  );
  const [visible, setVisible] = useState<TourStep[]>([]);

  const finish = useCallback(() => {
    localStorage.setItem(storageKey, "done");
    setIndex(null);
  }, [storageKey]);

  // Start once by itself, and whenever asked.
  useEffect(() => {
    const begin = () => {
      const list = present();
      if (!list.length) return;
      setVisible(list);
      setIndex(0);
    };
    const timer = autoStart && localStorage.getItem(storageKey) !== "done" ? setTimeout(begin, 900) : undefined;
    const onStart = (e: Event) => (e as CustomEvent).detail === id && begin();
    window.addEventListener(START_EVENT, onStart);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(START_EVENT, onStart);
    };
  }, [autoStart, id, present, storageKey]);

  // Follow the highlighted element as the page scrolls or resizes.
  useEffect(() => {
    if (index === null) return;
    const el = document.querySelector(`[data-tour="${visible[index]?.target}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    const measure = () => setRect(el.getBoundingClientRect());
    const t = setTimeout(measure, 350);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && finish();
    window.addEventListener("keydown", esc);
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("keydown", esc);
    };
  }, [index, visible, finish]);

  if (index === null || !rect || !visible[index]) return null;
  const step = visible[index];
  const pad = 6;
  const below = rect.bottom + 180 < window.innerHeight;
  const left = Math.min(Math.max(12, rect.left), window.innerWidth - 332);
  const last = index === visible.length - 1;

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {/* Dims everything except the highlighted part. */}
      <div
        className="pointer-events-none absolute rounded-xl ring-4 ring-amber-300 transition-all duration-300"
        style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: "0 0 0 9999px rgba(15, 23, 42, 0.55)" }}
      />
      <div
        className={cn("absolute w-80 rounded-2xl p-4 shadow-2xl", kid ? "bg-white text-slate-800" : "border border-border bg-surface text-foreground")}
        style={{ left, top: below ? rect.bottom + pad + 10 : undefined, bottom: below ? undefined : window.innerHeight - rect.top + pad + 10 }}
      >
        <p className="text-xs font-semibold text-muted-foreground">
          {index + 1} of {visible.length}
        </p>
        <h2 id="tour-title" className="mt-0.5 font-bold">
          {step.title}
        </h2>
        <p className="mt-1 text-sm leading-snug">{step.body}</p>
        <div className="mt-3 flex items-center gap-2">
          <button type="button" onClick={finish} className="text-sm font-medium text-muted-foreground hover:text-foreground">
            Skip tour
          </button>
          <span className="flex-1" />
          {index > 0 ? (
            <button type="button" onClick={() => setIndex(index - 1)} className="rounded-full px-3 py-1.5 text-sm font-semibold hover:bg-muted">
              Back
            </button>
          ) : null}
          <button type="button" onClick={() => (last ? finish() : setIndex(index + 1))} className={cn("rounded-full px-4 py-1.5 text-sm font-semibold text-white", kid ? "bg-indigo-600 hover:bg-indigo-700" : "bg-brand-600 hover:bg-brand-700")}>
            {last ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A button that starts the page's tour again. */
export function TourButton({ id, label = "Take the tour", className }: { id: string; label?: string; className?: string }) {
  return (
    <button type="button" onClick={() => startTour(id)} className={className ?? "text-sm font-medium text-brand-600 hover:underline"}>
      🧭 {label}
    </button>
  );
}

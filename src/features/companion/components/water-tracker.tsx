"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils/cn";

export const WATER_GOAL_GLASSES = 8;

/**
 * "How much water have you drunk today?": tap the glasses. Tapping the third
 * glass means three glasses so far; tapping the last filled glass again takes
 * one away. Saved straight away for the parent dashboard.
 */
export function WaterTracker({ compact = false, onSaved }: { compact?: boolean; onSaved?: (glasses: number) => void }) {
  const [glasses, setGlasses] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/kids/wellbeing")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { glasses?: number } | null) => {
        if (!cancelled) setGlasses(d?.glasses ?? 0);
      })
      .catch(() => !cancelled && setGlasses(0));
    return () => {
      cancelled = true;
    };
  }, []);

  const set = async (n: number) => {
    const next = n === glasses ? n - 1 : n;
    setGlasses(next);
    setSaving(true);
    try {
      const res = await fetch("/api/kids/wellbeing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ glasses: next }) });
      if (res.ok) onSaved?.(next);
    } finally {
      setSaving(false);
    }
  };

  const count = glasses ?? 0;
  return (
    <div className={cn("flex flex-col items-center gap-2", compact && "items-start")}>
      <p className={cn("font-semibold", compact ? "text-xs text-slate-500" : "text-sm text-slate-700")}>
        {compact ? "💧 Water today" : "How much water have you drunk today? Tap the glasses!"}
      </p>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Glasses of water today">
        {Array.from({ length: WATER_GOAL_GLASSES }, (_, i) => i + 1).map((n) => {
          const filled = n <= count;
          return (
            <button
              key={n}
              type="button"
              disabled={glasses === null || saving}
              onClick={() => void set(n)}
              aria-pressed={filled}
              aria-label={`${n} glass${n === 1 ? "" : "es"}`}
              className={cn(
                "flex items-center justify-center rounded-xl border transition",
                compact ? "h-8 w-7 text-base" : "h-12 w-10 text-2xl",
                filled ? "border-sky-300 bg-sky-100" : "border-slate-200 bg-white opacity-50 grayscale hover:opacity-80",
              )}
            >
              🥛
            </button>
          );
        })}
      </div>
      <p className={cn("tabular-nums", compact ? "text-xs text-slate-500" : "text-sm font-semibold text-sky-700")}>
        {glasses === null ? "…" : `${count} of ${WATER_GOAL_GLASSES} glasses${count >= WATER_GOAL_GLASSES ? " 🎉" : ""}`}
      </p>
    </div>
  );
}

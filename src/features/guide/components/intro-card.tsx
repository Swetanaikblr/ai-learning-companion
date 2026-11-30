"use client";

import { useSyncExternalStore } from "react";
import { HelpCircle, Volume2, X } from "lucide-react";
import { speak } from "@/features/companion/voice";
import { cn } from "@/lib/utils/cn";
import { guideFor } from "../content";

const EVENT = "alc-guide-change";
const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};

/**
 * "What happens here": a short explanation at the top of a module, shown until
 * dismissed (remembered on this device), with a link to open it again.
 * Children can have it read aloud.
 */
export function IntroCard({ guide: key, audience, storageId = "" }: { guide: string; audience: "child" | "parent"; storageId?: string }) {
  const guide = guideFor(key);
  const storageKey = `alc-intro-${audience}-${key}-${storageId}`;
  const hidden = useSyncExternalStore(subscribe, () => localStorage.getItem(storageKey) === "hidden", () => false);
  if (!guide) return null;
  const part = audience === "child" ? guide.child : guide.parent;
  if (!part.what) return null;
  const toggle = (hide: boolean) => {
    if (hide) localStorage.setItem(storageKey, "hidden");
    else localStorage.removeItem(storageKey);
    window.dispatchEvent(new Event(EVENT));
  };
  const kid = audience === "child";

  if (hidden) {
    return (
      <button type="button" onClick={() => toggle(false)} className={cn("mb-4 inline-flex items-center gap-1.5 text-sm font-medium", kid ? "text-indigo-700 hover:underline" : "text-muted-foreground hover:text-foreground")}>
        <HelpCircle className="h-4 w-4" /> What happens here?
      </button>
    );
  }
  return (
    <section aria-label={`About ${guide.title}`} className={cn("relative mb-5 rounded-2xl p-4 pr-10", kid ? "bg-indigo-50 text-indigo-950 ring-1 ring-indigo-100" : "border border-brand-200 bg-brand-50/60 dark:border-brand-900 dark:bg-brand-950/30")}>
      <button type="button" onClick={() => toggle(true)} className="absolute right-2 top-2 rounded-full p-1.5 opacity-70 hover:bg-black/5 hover:opacity-100" aria-label="Hide this guide">
        <X className="h-4 w-4" />
      </button>
      <p className="font-semibold">
        {guide.emoji} {kid ? "What happens here?" : `How ${guide.title} works`}
      </p>
      <p className={cn("mt-1 text-sm", kid ? "text-indigo-900" : "text-muted-foreground")}>{part.what}</p>
      {part.steps.length ? (
        <ol className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
          {part.steps.map((s, i) => (
            <li key={i} className="flex gap-2">
              <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold", kid ? "bg-indigo-600 text-white" : "bg-brand-600 text-white")}>{i + 1}</span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {kid ? (
          <button type="button" onClick={() => speak(`${part.what} ${part.steps.join(" ")}`)} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-indigo-700 shadow-sm hover:bg-indigo-100">
            <Volume2 className="h-4 w-4" /> Hear it
          </button>
        ) : null}
        <button type="button" onClick={() => toggle(true)} className={cn("rounded-full px-3 py-1.5 text-sm font-semibold", kid ? "bg-indigo-600 text-white hover:bg-indigo-700" : "bg-brand-600 text-white hover:bg-brand-700")}>
          Got it
        </button>
      </div>
    </section>
  );
}

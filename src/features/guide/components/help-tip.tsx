"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils/cn";

/** A small ⓘ button that explains something in a popover (click or keyboard; Escape or clicking away closes it). */
export function HelpTip({ title, text, className, kid = false }: { title?: string; text: string; className?: string; kid?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <span ref={box} className={cn("relative inline-flex", className)}>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        aria-controls={id}
        aria-label={title ? `What is ${title}?` : "More info"}
        className={cn("inline-flex h-6 w-6 items-center justify-center rounded-full transition-colors", kid ? "bg-white/90 text-indigo-600 shadow-sm hover:bg-white" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
      >
        <Info className="h-4 w-4" />
      </button>
      {open ? (
        <span id={id} role="dialog" aria-label={title ?? "Info"} className={cn("absolute right-0 top-7 z-30 w-64 rounded-xl p-3 text-left text-sm font-normal shadow-xl", kid ? "bg-white text-slate-700 ring-1 ring-indigo-100" : "border border-border bg-surface text-foreground")}>
          {title ? <span className="mb-1 block font-semibold">{title}</span> : null}
          <span className="block leading-snug">{text}</span>
        </span>
      ) : null}
    </span>
  );
}

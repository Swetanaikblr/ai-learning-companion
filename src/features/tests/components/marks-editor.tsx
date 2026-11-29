"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { changeMarks } from "../actions";

/** The marks for one answer, with a small editor so the parent can correct the AI. */
export function MarksEditor({ childId, testId, questionId, marks, max }: { childId: string; testId: string; questionId: string; marks: number | null; max: number }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(marks ?? 0));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!editing) {
    return (
      <button type="button" onClick={() => setEditing(true)} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold tabular-nums hover:bg-muted/70" title="Change the marks">
        {marks ?? "–"}/{max} <Pencil className="h-3 w-3 text-muted-foreground" />
      </button>
    );
  }
  return (
    <form
      className="flex shrink-0 flex-col items-end gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const res = await changeMarks(childId, testId, questionId, Number(value));
          if (!res.ok) return setError(res.error);
          setEditing(false);
          router.refresh();
        });
      }}
    >
      <span className="flex items-center gap-1 text-sm">
        <input type="number" min={0} max={max} step={0.5} value={value} onChange={(e) => setValue(e.target.value)} className="w-16 rounded-md border border-border bg-background px-2 py-0.5 text-right tabular-nums" aria-label="Marks" autoFocus disabled={pending} />
        <span className="text-muted-foreground">/{max}</span>
        <button type="submit" disabled={pending} className="rounded-md bg-brand-600 px-2 py-0.5 text-xs font-semibold text-white">
          Save
        </button>
        <button type="button" onClick={() => setEditing(false)} className="rounded-md px-1.5 py-0.5 text-xs text-muted-foreground">
          Cancel
        </button>
      </span>
      {error ? <span className="text-xs text-red-600">{error}</span> : null}
    </form>
  );
}

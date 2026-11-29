"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, FileText, Link2, RefreshCw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { removeMaterial, retryReading } from "../actions";
import type { MaterialItem } from "../server";
import { kindLabel } from "../text";

/** The child's study materials, grouped (e.g. "Unit test 1"), with what the AI can read. */
export function MaterialList({ childId, items }: { childId: string; items: MaterialItem[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  if (!items.length) return <p className="text-sm text-muted-foreground">No materials yet. Upload school notes, notebook photos or a worksheet above.</p>;

  // Grouped by subject: everything for Maths together, then Science, and so on.
  const groups = [...new Set(items.map((i) => i.subject ?? ""))].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) window.alert(res.error ?? "Something went wrong.");
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-5">
      {groups.map((g) => (
        <section key={g || "none"}>
          <h3 className="mb-2 text-sm font-semibold">
            {g || "Not for one subject"} <span className="font-normal text-muted-foreground">· {items.filter((i) => (i.subject ?? "") === g).length}</span>
          </h3>
          <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
            {items
              .filter((i) => (i.subject ?? "") === g)
              .map((m) => (
                <li key={m.id} className="flex flex-wrap items-start gap-3 px-3 py-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">{m.url && !m.files.length ? <Link2 className="h-4 w-4" /> : <FileText className="h-4 w-4" />}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {m.title} {m.collection ? <span className="ml-1 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700 dark:bg-brand-900/40 dark:text-brand-200">{m.collection}</span> : null}
                    </p>
                    <p className="text-xs text-muted-foreground">{[kindLabel(m.kind), m.chapter, m.pages ? `${m.pages} page${m.pages === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ")}</p>
                    {m.note ? <p className="mt-0.5 text-xs italic text-muted-foreground">{m.note}</p> : null}
                    {m.questions || m.lastPractice ? (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {m.questions ? `🎤 ${m.questions} practice question${m.questions === 1 ? "" : "s"}` : ""}
                        {m.questions && m.lastPractice ? " · " : ""}
                        {m.lastPractice ? `Last practice: ${m.lastPractice.correct}/${m.lastPractice.asked} right${m.lastPractice.partly ? `, ${m.lastPractice.partly} almost` : ""} (${new Date(m.lastPractice.at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })})` : ""}
                      </p>
                    ) : null}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                      {m.files.length ? (
                        m.status === "ready" ? (
                          <Badge tone="success">AI can use it</Badge>
                        ) : m.status === "failed" ? (
                          <Badge tone="warning">Couldn&apos;t read</Badge>
                        ) : (
                          <Badge tone="brand">Reading…</Badge>
                        )
                      ) : m.error ? (
                        <Badge tone="warning">AI can&apos;t read this link</Badge>
                      ) : (
                        <Badge>Link only</Badge>
                      )}
                      {m.files.map((f, i) => (
                        <a key={i} href={f.url} target="_blank" rel="noreferrer" className="font-medium text-brand-700 hover:underline">
                          {f.name}
                        </a>
                      ))}
                      {m.url ? (
                        <a href={m.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">
                          Open link <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null}
                    </div>
                    {m.status === "failed" && m.error ? <p className="mt-1 text-xs text-red-600">{m.error}</p> : null}
                    {!m.files.length && m.error ? <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{m.error} It won&apos;t appear in Practice or Homework help until the file is uploaded.</p> : null}
                  </div>
                  <div className="flex items-center gap-1">
                    {m.status === "failed" || m.status === "processing" || (!m.files.length && m.url) ? (
                      <Button variant="ghost" size="sm" disabled={pending} onClick={() => act(() => retryReading(childId, m.id))}>
                        {pending ? <Spinner className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />} Read again
                      </Button>
                    ) : null}
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        if (window.confirm(`Delete "${m.title}"?`)) act(() => removeMaterial(childId, m.id));
                      }}
                      className="rounded-md p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-600"
                      aria-label={`Delete ${m.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

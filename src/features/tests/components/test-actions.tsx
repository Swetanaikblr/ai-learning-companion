"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Download, Printer, RefreshCw, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { regenerateTest, removeTest, scheduleTest, unscheduleTest } from "../actions";
import { DURATIONS } from "../paper";

interface Props {
  childId: string;
  testId: string;
  childName: string;
  printed: boolean;
  scheduledAt: string | null;
  minutes: number;
  taken: boolean;
}

/** "YYYY-MM-DDTHH:mm" in the browser's local time, for a datetime-local input. */
function localInput(iso: string | null) {
  const d = iso ? new Date(iso) : new Date(Date.now() + 60 * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function TestActions({ childId, testId, childName, printed, scheduledAt, minutes: initialMinutes, taken }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(printed);
  const [confirmPrinted, setConfirmPrinted] = useState(printed);
  const [when, setWhen] = useState(localInput(scheduledAt));
  const [minutes, setMinutes] = useState(initialMinutes);
  const pdf = (kind: "paper" | "key") => `/api/tests/${testId}/pdf?child=${childId}&kind=${kind}`;

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, message: string, after?: () => void) => {
    setError(null);
    setDone(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) return setError(res.error ?? "Something went wrong.");
      setDone(message);
      after?.();
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-xl border border-border bg-surface p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-xs text-white">1</span> Download and print
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">Print the question paper for {childName}. Keep the answer key for yourself.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href={pdf("paper")} onClick={() => setDownloaded(true)} className={buttonVariants()}>
            <Download className="h-4 w-4" /> Question paper (PDF)
          </a>
          <a href={pdf("key")} className={buttonVariants({ variant: "secondary" })}>
            <Download className="h-4 w-4" /> Answer key (PDF)
          </a>
          {!printed ? (
            <Button variant="ghost" disabled={pending} onClick={() => run(() => regenerateTest(childId, testId), "A new paper is ready.")}>
              <RefreshCw className="h-4 w-4" /> Write a different paper
            </Button>
          ) : null}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-xs text-white">2</span> Printout ready? Set the exam time
        </h2>
        {taken ? (
          <p className="mt-2 text-sm text-muted-foreground">{childName} has already taken this test.</p>
        ) : (
          <>
            <label className="mt-3 flex items-center gap-3 text-sm">
              <input type="checkbox" checked={confirmPrinted} onChange={(e) => setConfirmPrinted(e.target.checked)} className="h-4 w-4" disabled={pending} />
              <span className="inline-flex items-center gap-1.5">
                <Printer className="h-4 w-4" /> I have printed the question paper{!downloaded ? " (download it first)" : ""}
              </span>
            </label>
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
              <Field label="Exam date and time" htmlFor="t-when">
                <Input id="t-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} disabled={!confirmPrinted || pending} />
              </Field>
              <Field label="Time allowed" htmlFor="t-mins">
                <Select id="t-mins" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} disabled={!confirmPrinted || pending}>
                  {DURATIONS.map((m) => (
                    <option key={m} value={m}>
                      {m} minutes
                    </option>
                  ))}
                </Select>
              </Field>
              <Button
                disabled={!confirmPrinted || !when || pending}
                onClick={() => run(() => scheduleTest(childId, testId, new Date(when).toISOString(), minutes), `Exam set for ${new Date(when).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}. ${childName} will hear an alarm then.`)}
              >
                <CalendarClock className="h-4 w-4" /> {scheduledAt ? "Update exam time" : "Schedule exam"}
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              At this time, Kids mode rings an alarm. Hand {childName} the paper; the timer starts, and when it ends {childName} has 5 minutes to upload photos of the answer sheets.
            </p>
            {scheduledAt ? (
              <Button variant="ghost" size="sm" className="mt-2" disabled={pending} onClick={() => run(() => unscheduleTest(childId, testId), "Exam cancelled. The test is hidden from your child again.")}>
                Cancel the scheduled exam
              </Button>
            ) : null}
          </>
        )}
      </section>

      {pending ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="h-4 w-4" /> Working… (writing a new paper takes about 20 seconds)
        </p>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {done ? <Alert tone="success">{done}</Alert> : null}

      <div>
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => {
            if (window.confirm("Delete this test? This can't be undone.")) run(() => removeTest(childId, testId), "Deleted.", () => router.push(`/children/${childId}/tests`));
          }}
        >
          <Trash2 className="h-4 w-4" /> Delete test
        </Button>
      </div>
    </div>
  );
}

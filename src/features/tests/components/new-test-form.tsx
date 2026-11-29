"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils/cn";
import { createTest } from "../actions";
import { DURATIONS, TOTAL_MARKS, marksPlan } from "../paper";

interface SubjectOption {
  id: string;
  name: string;
  chapters: { id: string; chapter_number: number; title: string }[];
}

interface MaterialOption {
  id: string;
  title: string;
  subjectId: string | null;
  collection: string | null;
}

/** Subject, chapters, total marks and time: the AI writes the paper from those chapters (and any school materials ticked). */
export function NewTestForm({ childId, childName, subjects, materials = [] }: { childId: string; childName: string; subjects: SubjectOption[]; materials?: MaterialOption[] }) {
  const router = useRouter();
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? "");
  const [chapterIds, setChapterIds] = useState<string[]>([]);
  const [totalMarks, setTotalMarks] = useState<number>(20);
  const [minutes, setMinutes] = useState<number>(45);
  const [title, setTitle] = useState("");
  const [materialIds, setMaterialIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const subject = subjects.find((s) => s.id === subjectId);
  const plan = useMemo(() => marksPlan(totalMarks), [totalMarks]);
  const count = (kind: string, marks?: number) => plan.filter((s) => s.kind === kind && (marks === undefined || s.marks === marks)).length;

  const toggle = (id: string) => setChapterIds((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]));
  // Materials for this subject, or not tied to any subject.
  const usable = materials.filter((m) => !m.subjectId || m.subjectId === subjectId);
  const groups = [...new Set(usable.map((m) => m.collection).filter((c): c is string => Boolean(c)))];
  const toggleMaterial = (id: string) => setMaterialIds((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]));

  const submit = () => {
    setError(null);
    start(async () => {
      const res = await createTest({ childId, subjectId, chapterIds, totalMarks, minutes, title: title || undefined, materialIds: materialIds.filter((id) => usable.some((m) => m.id === id)) });
      if (res.ok) router.push(`/children/${childId}/tests/${res.testId}`);
      else setError(res.error);
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Subject" htmlFor="t-subject">
          <Select
            id="t-subject"
            value={subjectId}
            onChange={(e) => {
              setSubjectId(e.target.value);
              setChapterIds([]);
            }}
            disabled={pending}
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Total marks" htmlFor="t-marks">
          <Select id="t-marks" value={totalMarks} onChange={(e) => setTotalMarks(Number(e.target.value))} disabled={pending}>
            {TOTAL_MARKS.map((m) => (
              <option key={m} value={m}>
                {m} marks
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Time allowed" htmlFor="t-time">
          <Select id="t-time" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} disabled={pending}>
            {DURATIONS.map((m) => (
              <option key={m} value={m}>
                {m >= 60 ? `${m / 60} hour${m === 60 ? "" : "s"}` : `${m} minutes`}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <fieldset disabled={pending}>
        <legend className="mb-2 text-sm font-medium">Chapters in the test</legend>
        {subject?.chapters.length ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {subject.chapters.map((c) => (
              <label
                key={c.id}
                className={cn("flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm", chapterIds.includes(c.id) ? "border-brand-500 bg-brand-50 dark:bg-brand-950/40" : "border-border hover:bg-muted")}
              >
                <input type="checkbox" checked={chapterIds.includes(c.id)} onChange={() => toggle(c.id)} className="h-4 w-4" />
                <span>
                  {c.chapter_number}. {c.title}
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No chapters with a book yet for this subject.</p>
        )}
      </fieldset>

      {usable.length ? (
        <fieldset disabled={pending}>
          <legend className="mb-1 text-sm font-medium">Also use your study materials (optional)</legend>
          <p className="mb-2 text-xs text-muted-foreground">Tick school notes or worksheets so the questions match what the teacher covered.</p>
          {groups.length ? (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {groups.map((g) => (
                <button key={g} type="button" onClick={() => setMaterialIds((all) => [...new Set([...all, ...usable.filter((m) => m.collection === g).map((m) => m.id)])])} className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted">
                  + All of &ldquo;{g}&rdquo;
                </button>
              ))}
            </div>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2">
            {usable.map((m) => (
              <label key={m.id} className={cn("flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm", materialIds.includes(m.id) ? "border-brand-500 bg-brand-50 dark:bg-brand-950/40" : "border-border hover:bg-muted")}>
                <input type="checkbox" checked={materialIds.includes(m.id)} onChange={() => toggleMaterial(m.id)} className="h-4 w-4" />
                <span className="min-w-0">
                  <span className="block truncate">📄 {m.title}</span>
                  {m.collection ? <span className="text-xs text-muted-foreground">{m.collection}</span> : null}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      <Field label="Title (optional)" htmlFor="t-title" hint="Leave empty and the AI will name the paper.">
        <Input id="t-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} disabled={pending} placeholder={`e.g. ${subject?.name ?? "Science"} unit test`} />
      </Field>

      <div className="rounded-lg border border-border bg-muted/50 p-4 text-sm">
        <p className="font-medium">The paper will have {plan.length} questions, like a school exam:</p>
        <ul className="mt-1 list-disc pl-5 text-muted-foreground">
          <li>Section A: {count("objective")} one-mark questions (multiple choice, fill in the blanks, true/false)</li>
          <li>
            Section B: {count("short", 2) ? `${count("short", 2)} × 2 marks` : ""}
            {count("short", 2) && count("short", 3) ? " and " : ""}
            {count("short", 3) ? `${count("short", 3)} × 3 marks` : ""} short answers
          </li>
          {count("long") ? <li>Section C: {count("long")} × 5 marks long answers</li> : null}
        </ul>
        <p className="mt-2 text-muted-foreground">Questions come only from {childName}&apos;s book chapters you choose. You get a printable paper with answer lines, and an answer key.</p>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex items-center gap-3">
        <Button type="button" onClick={submit} disabled={pending || !chapterIds.length}>
          {pending ? <Spinner className="h-4 w-4" /> : null} {pending ? "Writing the question paper… (about 20 seconds)" : "Create question paper"}
        </Button>
      </div>
    </div>
  );
}

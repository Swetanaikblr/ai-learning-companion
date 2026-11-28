"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Plus, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { Catalog } from "../queries";
import { CONTENT_LANGUAGES } from "../schema";
import { addVideoLinks, setVideoLinkArchived } from "../video-actions";
import { MAX_LINKS_PER_SAVE, type VideoLinksResult } from "../video-links";

interface Row {
  key: number;
  url: string;
  title: string;
  start: string;
}

const emptyRow = (key: number): Row => ({ key, url: "", title: "", start: "" });

/** Several video links for one chapter (or topic), saved together. No file needed. */
export function VideoLinksForm({ catalog }: { catalog: Catalog }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<VideoLinksResult | null>(null);

  // No default class: a link saved under the wrong class would show to the wrong children.
  const [gradeId, setGradeId] = useState<number | "">("");
  const [subjectId, setSubjectId] = useState("");
  const [chapterId, setChapterId] = useState("");
  const [topicId, setTopicId] = useState("");
  const [rows, setRows] = useState<Row[]>([emptyRow(1)]);
  const [nextKey, setNextKey] = useState(2);

  const subjects = useMemo(() => catalog.subjects.filter((s) => s.grade_id === gradeId && s.board_code === "CBSE"), [catalog, gradeId]);
  const chapters = useMemo(() => catalog.chapters.filter((c) => c.subject_id === subjectId), [catalog, subjectId]);
  const topics = useMemo(() => catalog.topics.filter((t) => t.chapter_id === chapterId), [catalog, chapterId]);
  const chapterNumber = chapters.find((c) => c.id === chapterId)?.chapter_number;

  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};
  const filled = rows.filter((r) => r.url.trim());
  // Field errors index into the filled rows only (empty rows are not sent).
  const rowError = (row: Row, field: "url" | "start") => {
    const i = filled.indexOf(row);
    return i >= 0 ? errors[`links.${i}.${field}`] : undefined;
  };
  const setRow = (key: number, change: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    start(async () => {
      const res = await addVideoLinks({
        gradeId,
        subjectId,
        chapterId,
        topicId: topicId || undefined,
        language: text("language"),
        source: text("source") || undefined,
        license: text("license") || undefined,
        links: filled.map((r) => ({ url: r.url.trim(), title: r.title.trim() || undefined, start: r.start.trim() || undefined })),
        authorized: form.get("authorized") === "on",
      });
      setResult(res);
      if (res.ok) {
        setRows([emptyRow(nextKey)]);
        setNextKey((k) => k + 1);
        router.refresh();
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
      <fieldset className="grid gap-4 sm:grid-cols-2" disabled={pending}>
        <legend className="mb-2 text-sm font-semibold">Where these videos belong</legend>
        <Field label="Grade" htmlFor="v-grade" error={errors.gradeId}>
          <Select
            id="v-grade"
            value={gradeId}
            aria-invalid={Boolean(errors.gradeId)}
            onChange={(e) => {
              setGradeId(e.target.value ? Number(e.target.value) : "");
              setSubjectId("");
              setChapterId("");
              setTopicId("");
            }}
          >
            <option value="">Choose a class…</option>
            {catalog.grades.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Subject" htmlFor="v-subject" error={errors.subjectId}>
          <Select
            id="v-subject"
            value={subjectId}
            onChange={(e) => {
              setSubjectId(e.target.value);
              setChapterId("");
              setTopicId("");
            }}
            aria-invalid={Boolean(errors.subjectId)}
            disabled={!gradeId}
          >
            <option value="">{gradeId ? "Choose a subject…" : "Choose a class first"}</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Chapter" htmlFor="v-chapter" error={errors.chapterId} hint={subjectId && !chapters.length ? "Upload the textbook first, or add the chapter through Upload content." : undefined}>
          <Select
            id="v-chapter"
            value={chapterId}
            onChange={(e) => {
              setChapterId(e.target.value);
              setTopicId("");
            }}
            disabled={!subjectId}
            aria-invalid={Boolean(errors.chapterId)}
          >
            <option value="">{chapters.length ? "Choose a chapter…" : "No chapters yet"}</option>
            {chapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.chapter_number}. {c.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Topic (optional)" htmlFor="v-topic" hint="Leave as “Whole chapter” unless the videos are about one topic.">
          <Select id="v-topic" value={topicId} onChange={(e) => setTopicId(e.target.value)} disabled={!chapterId}>
            <option value="">Whole chapter</option>
            {topics.map((t) => (
              <option key={t.id} value={t.id}>
                {chapterNumber}.{t.topic_number} {t.title}
              </option>
            ))}
          </Select>
        </Field>
      </fieldset>

      <fieldset className="flex flex-col gap-3" disabled={pending}>
        <legend className="mb-1 text-sm font-semibold">Video links</legend>
        <p className="-mt-1 text-xs text-muted-foreground">
          YouTube, Vimeo, DIKSHA or any https link. Titles of YouTube videos are filled in automatically if you leave them empty. “Starts at” is optional (e.g. 1:20).
        </p>
        {rows.map((row, i) => (
          <div key={row.key} className="grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-[1fr_1fr_6rem_auto] sm:items-start">
            <Field label={rows.length > 1 ? `Link ${i + 1}` : "Link"} htmlFor={`url-${row.key}`} error={rowError(row, "url")}>
              <Input
                id={`url-${row.key}`}
                type="url"
                inputMode="url"
                placeholder="https://www.youtube.com/watch?v=…"
                value={row.url}
                onChange={(e) => setRow(row.key, { url: e.target.value })}
                aria-invalid={Boolean(rowError(row, "url"))}
              />
            </Field>
            <Field label="Title (optional)" htmlFor={`title-${row.key}`}>
              <Input id={`title-${row.key}`} maxLength={200} value={row.title} onChange={(e) => setRow(row.key, { title: e.target.value })} />
            </Field>
            <Field label="Starts at" htmlFor={`start-${row.key}`} error={rowError(row, "start")}>
              <Input
                id={`start-${row.key}`}
                placeholder="0:00"
                maxLength={12}
                value={row.start}
                onChange={(e) => setRow(row.key, { start: e.target.value })}
                aria-invalid={Boolean(rowError(row, "start"))}
              />
            </Field>
            {rows.length > 1 ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="sm:mt-7"
                aria-label={`Remove link ${i + 1}`}
                onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            ) : (
              <span className="hidden sm:block sm:w-10" aria-hidden />
            )}
          </div>
        ))}
        {rows.length < MAX_LINKS_PER_SAVE ? (
          <button
            type="button"
            className="group inline-flex items-center gap-2 self-start rounded-full text-sm font-medium text-brand-600 hover:text-brand-700 dark:text-brand-300"
            onClick={() => {
              const key = nextKey;
              setRows((all) => [...all, emptyRow(key)]);
              setNextKey((k) => k + 1);
              // Put the cursor in the new link box.
              requestAnimationFrame(() => document.getElementById(`url-${key}`)?.focus());
            }}
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-white shadow-sm group-hover:bg-brand-700">
              <Plus className="h-4 w-4" />
            </span>
            Add another link
          </button>
        ) : null}
        {errors.links ? <p className="text-sm text-red-600 dark:text-red-400">{errors.links}</p> : null}
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-3" disabled={pending}>
        <Field label="Language" htmlFor="v-language">
          <Select id="v-language" name="language" defaultValue="en">
            {CONTENT_LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Source (optional)" htmlFor="v-source" hint="Channel or organisation.">
          <Input id="v-source" name="source" maxLength={300} />
        </Field>
        <Field label="Licence or permission (optional)" htmlFor="v-license">
          <Input id="v-license" name="license" maxLength={300} />
        </Field>
      </fieldset>

      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="authorized" className="mt-0.5 h-4 w-4 rounded border-border" disabled={pending} />
        <span>
          I confirm these videos are suitable for children and may be shown in AI Learning Companion.
          {errors.authorized ? <span className="mt-1 block text-red-600 dark:text-red-400">{errors.authorized}</span> : null}
        </span>
      </label>

      {result ? (
        result.ok ? (
          <Alert tone="success">
            Added {result.added} video link{result.added === 1 ? "" : "s"}
            {result.skipped ? ` (${result.skipped} already linked to this chapter, skipped)` : ""}.
          </Alert>
        ) : (
          <Alert tone="error">{result.error}</Alert>
        )
      ) : null}

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending || !filled.length}>
          {pending ? <Spinner className="h-4 w-4" /> : null} Save {filled.length || ""} link{filled.length === 1 ? "" : "s"}
        </Button>
      </div>
    </form>
  );
}

export function VideoLinkArchiveButton({ id, archived }: { id: string; archived: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await setVideoLinkArchived(id, !archived);
          router.refresh();
        })
      }
    >
      {pending ? <Spinner className="h-3.5 w-3.5" /> : archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
      {archived ? "Restore" : "Remove"}
    </Button>
  );
}

"use client";

import { useMemo, useRef, useState, type DragEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileUp, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { createClient } from "@/lib/supabase/client";
import { finalizeContentUpload, prepareContentUpload } from "../actions";
import { MAX_UPLOAD_BYTES, SUPPORTED_MIME_TYPES, type SupportedMimeType } from "../ingestion/types";
import type { Catalog } from "../queries";
import { CONTENT_LANGUAGES, DOCUMENT_TYPES, type PrepareUploadInput, type UploadActionResult } from "../schema";

const ACCEPT = Object.entries(SUPPORTED_MIME_TYPES)
  .flatMap(([mime, info]) => [mime, ...info.extensions])
  .join(",");

/** Browsers report some types inconsistently (e.g. .md as ""), so fall back to the extension. */
function detectMime(file: File): SupportedMimeType | null {
  if (file.type in SUPPORTED_MIME_TYPES) return file.type as SupportedMimeType;
  const name = file.name.toLowerCase();
  for (const [mime, info] of Object.entries(SUPPORTED_MIME_TYPES)) {
    if ((info.extensions as readonly string[]).some((ext) => name.endsWith(ext))) return mime as SupportedMimeType;
  }
  return null;
}

async function sha256(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

type Step = "idle" | "hashing" | "preparing" | "uploading" | "finalizing";
const STEP_TEXT: Record<Step, string> = {
  idle: "",
  hashing: "Checking the file…",
  preparing: "Checking for duplicates…",
  uploading: "Uploading to private storage…",
  finalizing: "Verifying and starting processing…",
};

interface Props {
  catalog: Catalog;
  /** Upload a new version of this document instead of creating one. */
  document?: { id: string; title: string };
  capabilities: { ocr: boolean; embeddings: boolean };
}

export function UploadForm({ catalog, document, capabilities }: Props) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [step, setStep] = useState<Step>("idle");
  const [result, setResult] = useState<Extract<UploadActionResult, { ok: false }> | null>(null);

  const [gradeId, setGradeId] = useState<number>(catalog.grades[0]?.id ?? 6);
  const [subjectId, setSubjectId] = useState("");
  const [chapterMode, setChapterMode] = useState<"detect" | "existing" | "new">("detect");
  const [chapterId, setChapterId] = useState("");
  const [documentType, setDocumentType] = useState("textbook");
  const isVideo = documentType === "video";

  const subjects = useMemo(() => catalog.subjects.filter((s) => s.grade_id === gradeId && s.board_code === "CBSE"), [catalog, gradeId]);
  const chapters = useMemo(() => catalog.chapters.filter((c) => c.subject_id === subjectId), [catalog, subjectId]);
  const busy = step !== "idle";
  const errors = result?.fieldErrors ?? {};
  const err = (key: string) => errors[key]?.[0];

  const pickFile = (picked: File | undefined | null) => {
    setResult(null);
    if (!picked) return setFile(null);
    if (!detectMime(picked)) {
      setFile(null);
      setResult({ ok: false, error: `“${picked.name}” is not a supported type. Use PDF, Word (.docx), text, Markdown, subtitles (.vtt/.srt) or a scanned image.` });
      return;
    }
    if (picked.size > MAX_UPLOAD_BYTES) {
      setFile(null);
      setResult({ ok: false, error: "Files must be 100 MB or smaller. Split very large books by chapter." });
      return;
    }
    setFile(picked);
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    pickFile(event.dataTransfer.files?.[0]);
  };

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResult(null);
    if (!file) {
      setResult({ ok: false, error: "Choose a file to upload." });
      return;
    }
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();

    try {
      // The server re-validates this; `true` is the only value it accepts.
      const authorized = (form.get("authorized") === "on") as true;
      setStep("hashing");
      const fileMeta = { fileName: file.name, mimeType: detectMime(file)!, sizeBytes: file.size, sha256: await sha256(file) };
      const upload: PrepareUploadInput = document
        ? { kind: "version", documentId: document.id, changeNote: text("changeNote") || undefined, authorized, file: fileMeta }
        : {
            kind: "new",
            file: fileMeta,
            document: {
              boardCode: "CBSE",
              gradeId,
              subjectId,
              chapterMode,
              chapterId: chapterMode === "existing" ? chapterId || undefined : undefined,
              newChapterNumber: chapterMode === "new" ? Number(text("newChapterNumber")) || undefined : undefined,
              newChapterTitle: chapterMode === "new" ? text("newChapterTitle") : undefined,
              title: text("title"),
              description: text("description") || undefined,
              documentType,
              mediaUrl: isVideo ? text("mediaUrl") || undefined : undefined,
              language: text("language") as "en" | "hi",
              source: text("source"),
              license: text("license"),
              authorized,
            },
          };

      setStep("preparing");
      const prepared = await prepareContentUpload(upload);
      if (!prepared.ok) {
        setResult(prepared);
        return;
      }

      setStep("uploading");
      const { error } = await createClient()
        .storage.from("academic-content")
        .uploadToSignedUrl(prepared.path!, prepared.token!, file, { contentType: fileMeta.mimeType });
      if (error) {
        setResult({ ok: false, error: `Upload failed: ${error.message}` });
        return;
      }

      setStep("finalizing");
      const finalized = await finalizeContentUpload({ upload, versionId: prepared.versionId });
      if (!finalized.ok) {
        setResult(finalized);
        return;
      }
      router.push(`/admin/content/${finalized.documentId}?version=${finalized.versionId}`);
    } catch (error) {
      setResult({ ok: false, error: error instanceof Error ? error.message : "Something went wrong. Try again." });
    } finally {
      setStep("idle");
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
      {!capabilities.embeddings ? (
        <Alert tone="warning">
          <strong>Embeddings are not configured.</strong> Uploads are stored, but processing stops at the embedding step until{" "}
          <code>VOYAGE_API_KEY</code> is set. Failed versions can be retried afterwards.
        </Alert>
      ) : null}
      {!capabilities.ocr ? (
        <Alert tone="info">
          Scanned PDFs and images need OCR, which uses Claude. Set <code>ANTHROPIC_API_KEY</code> to process them.
        </Alert>
      ) : null}

      {!document ? (
        <fieldset className="grid gap-4 sm:grid-cols-2" disabled={busy}>
          <legend className="mb-2 text-sm font-semibold">Where this content belongs</legend>
          <Field label="Board" htmlFor="board">
            <Select id="board" name="board" defaultValue="CBSE" disabled>
              {catalog.boards.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.code} — {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Grade" htmlFor="gradeId" error={err("gradeId")}>
            <Select
              id="gradeId"
              value={gradeId}
              onChange={(e) => {
                setGradeId(Number(e.target.value));
                setSubjectId("");
                setChapterId("");
              }}
            >
              {catalog.grades.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Subject" htmlFor="subjectId" error={err("subjectId")}>
            <Select
              id="subjectId"
              value={subjectId}
              aria-invalid={Boolean(err("subjectId"))}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setChapterId("");
              }}
            >
              <option value="">Choose a subject…</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Chapters"
            htmlFor="chapterMode"
            error={err("chapterMode")}
            hint={isVideo ? "Choose the chapter this video explains." : "Whole books: chapters and topics are detected from headings such as “Chapter 3” and “3.2 …”."}
          >
            <Select id="chapterMode" value={chapterMode} onChange={(e) => setChapterMode(e.target.value as typeof chapterMode)} aria-invalid={Boolean(err("chapterMode"))}>
              <option value="detect" disabled={isVideo}>Detect chapters from the document</option>
              <option value="existing" disabled={!subjectId}>
                This file is one existing chapter
              </option>
              <option value="new" disabled={!subjectId}>
                This file is a new chapter
              </option>
            </Select>
          </Field>
          {chapterMode === "existing" ? (
            <Field label="Chapter" htmlFor="chapterId" error={err("chapterId")} className="sm:col-span-2">
              <Select id="chapterId" value={chapterId} onChange={(e) => setChapterId(e.target.value)} aria-invalid={Boolean(err("chapterId"))}>
                <option value="">{chapters.length ? "Choose a chapter…" : "No chapters yet for this subject"}</option>
                {chapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.chapter_number}. {c.title}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {chapterMode === "new" ? (
            <>
              <Field label="Chapter number" htmlFor="newChapterNumber" error={err("newChapterNumber")}>
                <Input id="newChapterNumber" name="newChapterNumber" type="number" min={1} max={60} inputMode="numeric" />
              </Field>
              <Field label="Chapter title" htmlFor="newChapterTitle" error={err("newChapterTitle")}>
                <Input id="newChapterTitle" name="newChapterTitle" maxLength={150} />
              </Field>
            </>
          ) : null}
        </fieldset>
      ) : null}

      {!document ? (
        <fieldset className="grid gap-4 sm:grid-cols-2" disabled={busy}>
          <legend className="mb-2 text-sm font-semibold">About the document</legend>
          <Field label="Title" htmlFor="title" error={err("title")} className="sm:col-span-2">
            <Input id="title" name="title" maxLength={200} placeholder="e.g. Science Textbook for Class 8 (2025-26)" aria-invalid={Boolean(err("title"))} />
          </Field>
          <Field label="Type" htmlFor="documentType">
            <Select
              id="documentType"
              name="documentType"
              value={documentType}
              onChange={(e) => {
                setDocumentType(e.target.value);
                if (e.target.value === "video" && chapterMode === "detect") setChapterMode("existing");
              }}
            >
              {DOCUMENT_TYPES.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Language" htmlFor="language">
            <Select id="language" name="language" defaultValue="en">
              {CONTENT_LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </Select>
          </Field>
          {isVideo ? (
            <Field
              label="Video link"
              htmlFor="mediaUrl"
              error={err("mediaUrl")}
              className="sm:col-span-2"
              hint={
                <>
                  Only needed if you have the video&apos;s subtitles or transcript: it lets the tutor learn from what is said in the video. To just add video links (several at once, no file), use{" "}
                  <Link href="/admin/content/videos" className="font-medium text-brand-600 hover:underline">
                    Videos
                  </Link>
                  .
                </>
              }
            >
              <Input id="mediaUrl" name="mediaUrl" type="url" inputMode="url" placeholder="https://www.youtube.com/watch?v=…" maxLength={500} aria-invalid={Boolean(err("mediaUrl"))} />
            </Field>
          ) : null}
          <Field label="Source" htmlFor="source" error={err("source")} hint={isVideo ? "Channel or organisation that made the video." : "Publisher or where the file came from."}>
            <Input id="source" name="source" maxLength={300} aria-invalid={Boolean(err("source"))} />
          </Field>
          <Field label="Licence or permission" htmlFor="license" error={err("license")} hint="e.g. a licence name or a permission reference.">
            <Input id="license" name="license" maxLength={300} aria-invalid={Boolean(err("license"))} />
          </Field>
          <Field label="Description (optional)" htmlFor="description" className="sm:col-span-2">
            <Textarea id="description" name="description" maxLength={1000} rows={2} />
          </Field>
        </fieldset>
      ) : (
        <Field label="What changed in this version? (optional)" htmlFor="changeNote">
          <Input id="changeNote" name="changeNote" maxLength={500} placeholder="e.g. 2026-27 reprint with corrected chapter 4" disabled={busy} />
        </Field>
      )}

      <div>
        <span className="mb-1.5 block text-sm font-medium">File</span>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
            dragging ? "border-brand-500 bg-brand-50 dark:bg-brand-950/40" : "border-border"
          }`}
        >
          {file ? (
            <div className="flex items-center gap-3 text-sm">
              <FileUp className="h-5 w-5 text-brand-600" aria-hidden />
              <span className="font-medium">{file.name}</span>
              <span className="text-muted-foreground">{formatSize(file.size)}</span>
              <Button type="button" variant="ghost" size="icon" aria-label="Remove file" onClick={() => pickFile(null)} disabled={busy}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <>
              <FileUp className="h-6 w-6 text-muted-foreground" aria-hidden />
              <p className="text-sm">
                Drag a file here or{" "}
                <button type="button" className="font-medium text-brand-600 underline-offset-2 hover:underline" onClick={() => fileInput.current?.click()}>
                  choose one
                </button>
              </p>
              <p className="text-xs text-muted-foreground">
                {isVideo
                  ? "The video's subtitles (.vtt or .srt) or transcript (.txt, e.g. copied from YouTube's “Show transcript”)"
                  : "PDF (including scanned), Word .docx, .txt, .md, subtitles .vtt/.srt, or PNG/JPEG/WebP scans · up to 100 MB"}
              </p>
            </>
          )}
          <input ref={fileInput} type="file" accept={ACCEPT} className="sr-only" onChange={(e) => pickFile(e.target.files?.[0])} aria-label="Choose file" />
        </div>
      </div>

      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="authorized" className="mt-0.5 h-4 w-4 rounded border-border" disabled={busy} />
        <span>
          I confirm this content is authorised for use in AI Learning Companion (we own it, it is openly licensed, or we have permission).
          {err("authorized") ? <span className="mt-1 block text-red-600 dark:text-red-400">{err("authorized")}</span> : null}
        </span>
      </label>

      {result ? (
        <Alert tone="error">
          {result.error}
          {result.duplicateOf ? (
            <>
              {" "}
              <Link href={`/admin/content/${result.duplicateOf.documentId}`} className="font-medium underline">
                Open the existing document
              </Link>
            </>
          ) : null}
        </Alert>
      ) : null}

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? <Spinner className="h-4 w-4" /> : <FileUp className="h-4 w-4" />}
          {busy ? STEP_TEXT[step] : document ? "Upload new version" : "Upload and process"}
        </Button>
        {document ? null : (
          <p className="text-xs text-muted-foreground">Originals are stored privately. Processing continues in the background.</p>
        )}
      </div>
    </form>
  );
}

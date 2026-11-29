"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Link2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils/cn";
import { saveMaterial, startMaterialUpload } from "../actions";
import { MATERIAL_KINDS, MATERIAL_TYPES, MAX_MATERIAL_BYTES, MAX_MATERIAL_FILES } from "../text";

interface Props {
  childId: string;
  childName: string;
  subjects: { id: string; name: string; chapters: { id: string; label: string }[] }[];
  collections: string[];
}

/** Photos are shrunk to at most 2000 px JPEG (sharp enough to read, quick to upload). HEIC is sent as it is. */
async function shrinkPhoto(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

/** Add a study material: files (PDF, Word, photos of a notebook) or a link to a reference book. */
export function MaterialForm({ childId, childName, subjects, collections }: Props) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"files" | "link">("files");
  const [files, setFiles] = useState<File[]>([]);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<string>("notes");
  const [subjectId, setSubjectId] = useState("");
  const [chapterId, setChapterId] = useState("");
  const [collection, setCollection] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const subject = subjects.find((s) => s.id === subjectId);

  const pick = (list: FileList | null) => {
    setError(null);
    setDone(null);
    const chosen = [...(list ?? [])];
    if (chosen.length > MAX_MATERIAL_FILES) return setError(`Choose up to ${MAX_MATERIAL_FILES} files at a time.`);
    const bad = chosen.find((f) => !MATERIAL_TYPES[(f.name.split(".").pop() ?? "").toLowerCase()]);
    if (bad) return setError(`"${bad.name}" isn't a PDF, Word file or photo.`);
    const big = chosen.find((f) => f.size > MAX_MATERIAL_BYTES && !f.type.startsWith("image/"));
    if (big) return setError(`"${big.name}" is over 25 MB. Split it into smaller files.`);
    setFiles(chosen);
    if (!title && chosen[0]) setTitle(chosen.length > 1 ? `${chosen[0].name.replace(/\.[^.]+$/, "")} (${chosen.length} pages)` : chosen[0].name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
    if (chosen.length && chosen.every((f) => f.type.startsWith("image/")) && kind === "notes") setKind("homework");
  };

  const reset = () => {
    setFiles([]);
    setUrl("");
    setTitle("");
    setNote("");
    if (input.current) input.current.value = "";
  };

  const submit = async () => {
    setError(null);
    setDone(null);
    try {
      let uploaded: { path: string; size: number }[] = [];
      if (mode === "files") {
        if (!files.length) throw new Error("Choose at least one file.");
        setBusy("Uploading…");
        const started = await startMaterialUpload(childId, files.map((f) => f.name));
        if (!started.ok) throw new Error(started.error);
        const storage = createClient().storage.from("family-files");
        for (const [i, file] of files.entries()) {
          setBusy(`Uploading ${i + 1} of ${files.length}…`);
          const ext = (file.name.split(".").pop() ?? "").toLowerCase();
          const body = file.type.startsWith("image/") ? await shrinkPhoto(file) : file;
          const { error: upErr } = await storage.upload(started.paths[i], body, { contentType: MATERIAL_TYPES[ext], upsert: false });
          if (upErr) throw new Error(`Upload failed: ${upErr.message}`);
          uploaded.push({ path: started.paths[i], size: body.size });
        }
        setBusy(files.some((f) => f.type.startsWith("image/")) ? "Reading the pages with AI… (photos take up to a minute)" : "Reading the text…");
      } else {
        if (!url.trim()) throw new Error("Paste the link.");
        uploaded = [];
        setBusy("Opening the link and reading it…");
      }
      const res = await saveMaterial(childId, {
        title: title || (mode === "link" ? url : "Study material"),
        kind: mode === "link" && kind === "notes" ? "reference" : kind,
        subjectId: subjectId || null,
        chapterId: chapterId || null,
        collection: collection || null,
        note: note || null,
        url: mode === "link" ? url.trim() : null,
        files: uploaded,
      });
      if (!res.ok) throw new Error(res.error);
      if (mode === "link" && !res.readable) {
        // Saved as a link, but the AI can't read it: say why (e.g. Scribd needs sign-in).
        setError(`Link saved, but the AI can't read it. ${res.note ?? "Upload the file instead."}`);
      } else if (!res.readable) {
        setError(res.note ?? "Saved, but the text couldn't be read. Try a clearer file.");
      } else {
        setDone(`${mode === "link" ? "Read from the link and saved." : "Saved."} The AI can now use it in ${childName}'s Homework help and Practice, and you can include it in tests.`);
      }
      reset();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-1 rounded-lg bg-muted p-1 text-sm" role="tablist" aria-label="Add a file or a link">
        {(
          [
            ["files", "Upload files", FileUp],
            ["link", "Add a link", Link2],
          ] as const
        ).map(([value, label, Icon]) => (
          <button key={value} type="button" role="tab" aria-selected={mode === value} onClick={() => setMode(value)} disabled={Boolean(busy)} className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 font-medium", mode === value ? "bg-surface shadow-sm" : "text-muted-foreground hover:text-foreground")}>
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>

      {mode === "files" ? (
        <div>
          <input ref={input} type="file" multiple accept=".pdf,.docx,.txt,.md,.jpg,.jpeg,.png,.webp,.heic,.heif,image/*,application/pdf" onChange={(e) => pick(e.target.files)} disabled={Boolean(busy)} className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-2 file:text-sm file:font-medium" aria-label="Choose files" />
          <p className="mt-1 text-xs text-muted-foreground">PDF, Word, or photos of notebook pages (select all the pages together; they become one item). Up to {MAX_MATERIAL_FILES} files.</p>
          {files.length > 1 ? <p className="mt-1 text-xs">{files.length} files chosen</p> : null}
        </div>
      ) : (
        <Field label="Link" htmlFor="m-url" hint="The AI can read Google Drive and Google Docs files shared as “Anyone with the link”, Dropbox links, and links straight to a PDF or photo. Sites that need signing in (like Scribd) can't be read: download the file and upload it instead.">
          <Input id="m-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" disabled={Boolean(busy)} />
        </Field>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title" htmlFor="m-title">
          <Input id="m-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="e.g. Science notes – Chapter 3" disabled={Boolean(busy)} />
        </Field>
        <Field label="What is it?" htmlFor="m-kind">
          <Select id="m-kind" value={kind} onChange={(e) => setKind(e.target.value)} disabled={Boolean(busy)}>
            {MATERIAL_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Subject (optional)" htmlFor="m-subject">
          <Select
            id="m-subject"
            value={subjectId}
            onChange={(e) => {
              setSubjectId(e.target.value);
              setChapterId("");
            }}
            disabled={Boolean(busy)}
          >
            <option value="">Any subject</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Chapter (optional)" htmlFor="m-chapter">
          <Select id="m-chapter" value={chapterId} onChange={(e) => setChapterId(e.target.value)} disabled={!subject || Boolean(busy)}>
            <option value="">{subject ? "Whole subject / several chapters" : "Choose a subject first"}</option>
            {subject?.chapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Group (optional)" htmlFor="m-group" hint="Keep things together, e.g. everything for Unit test 1.">
          <Input id="m-group" list="m-groups" value={collection} onChange={(e) => setCollection(e.target.value)} maxLength={60} placeholder="e.g. Unit test 1" disabled={Boolean(busy)} />
          <datalist id="m-groups">
            {collections.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Note (optional)" htmlFor="m-note">
          <Input id="m-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Teacher said pages 4–9 are important" disabled={Boolean(busy)} />
        </Field>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {done ? <Alert tone="success">{done}</Alert> : null}
      <div className="flex items-center gap-3">
        <Button onClick={() => void submit()} disabled={Boolean(busy) || (mode === "files" ? !files.length : !url.trim())}>
          {busy ? <Spinner className="h-4 w-4" /> : mode === "files" ? <FileUp className="h-4 w-4" /> : <Link2 className="h-4 w-4" />} {busy ?? (mode === "files" ? "Upload and read" : "Save and read link")}
        </Button>
      </div>
    </div>
  );
}

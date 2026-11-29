"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { createClient } from "@/lib/supabase/client";
import { finishUpload, startUpload } from "../actions";

const MAX_BYTES = 100 * 1024 * 1024;
const TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime" };

/** Upload a video from this computer or phone into the family's private storage. */
export function VideoUpload({ childId, childName }: { childId: string; childName: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const pick = (f: File | null) => {
    setError(null);
    setDone(null);
    if (!f) return setFile(null);
    const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
    if (!TYPES[ext]) return setError("Choose an MP4, WebM or MOV video.");
    if (f.size > MAX_BYTES) return setError(`That video is ${(f.size / 1024 / 1024).toFixed(0)} MB. Videos can be up to 100 MB.`);
    setFile(f);
    setTitle(f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 200));
  };

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const ext = file.name.split(".").pop()!.toLowerCase();
      const mimeType = TYPES[ext];
      const started = await startUpload(childId, file.name);
      if (!started.ok) throw new Error(started.error);
      // Straight from the browser to private storage (too big to pass through the app server).
      const { error: uploadError } = await createClient().storage.from("family-files").upload(started.path, file, { contentType: mimeType, upsert: false });
      if (uploadError) throw new Error(uploadError.message.includes("size") ? "That video is too big (up to 100 MB)." : `Upload failed: ${uploadError.message}`);
      const saved = await finishUpload(childId, { path: started.path, title, mimeType, size: file.size });
      if (!saved.ok) throw new Error(saved.error);
      setDone(`Uploaded. "${title || "Your video"}" is on ${childName}'s Watch screen.`);
      setFile(null);
      setTitle("");
      if (input.current) input.current.value = "";
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <input ref={input} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.m4v,.webm,.mov" className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-2 file:text-sm file:font-medium" onChange={(e) => pick(e.target.files?.[0] ?? null)} disabled={busy} aria-label="Choose a video file" />
      {file ? (
        <>
          <Field label="Title" htmlFor="v-title">
            <Input id="v-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} disabled={busy} />
          </Field>
          <p className="text-xs text-muted-foreground">
            {(file.size / 1024 / 1024).toFixed(1)} MB · stays private to your family
          </p>
          <div>
            <Button onClick={() => void upload()} disabled={busy || !title.trim()}>
              {busy ? <Spinner className="h-4 w-4" /> : <Upload className="h-4 w-4" />} {busy ? "Uploading… (large videos take a minute)" : "Upload video"}
            </Button>
          </div>
        </>
      ) : (
        <p className="text-xs text-muted-foreground">MP4, WebM or MOV (iPhone), up to 100 MB.</p>
      )}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {done ? <Alert tone="success">{done}</Alert> : null}
    </div>
  );
}

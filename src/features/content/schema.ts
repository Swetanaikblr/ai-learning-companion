import { z } from "zod";
import { isSupportedMimeType, MAX_UPLOAD_BYTES, SUPPORTED_MIME_TYPES } from "./ingestion/types";

export const CONTENT_GRADES = [6, 7, 8, 9, 10] as const;

export const DOCUMENT_TYPES = [
  { value: "textbook", label: "Textbook" },
  { value: "notes", label: "Notes" },
  { value: "worksheet", label: "Worksheet" },
  { value: "question_paper", label: "Question paper" },
  { value: "syllabus", label: "Syllabus" },
  { value: "reference", label: "Reference" },
  { value: "video", label: "Video transcript (optional extra)" },
  { value: "other", label: "Other" },
] as const;

export const CONTENT_LANGUAGES = [
  { value: "en", label: "English" },
  { value: "hi", label: "Hindi" },
] as const;

const fileSchema = z
  .object({
    fileName: z.string().trim().min(1).max(255),
    mimeType: z.string().refine(isSupportedMimeType, "This file type is not supported"),
    sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES, "Files must be 100 MB or smaller"),
    sha256: z.string().regex(/^[0-9a-f]{64}$/, "Invalid file hash"),
  })
  .refine(
    (f) =>
      isSupportedMimeType(f.mimeType) &&
      (SUPPORTED_MIME_TYPES[f.mimeType].extensions as readonly string[]).some((ext) => f.fileName.toLowerCase().endsWith(ext)),
    { message: "The file extension does not match its type", path: ["fileName"] },
  );

/** A first upload creates a document; its metadata places it in the curriculum. */
export const newDocumentSchema = z
  .object({
    boardCode: z.string().regex(/^[A-Z][A-Z0-9_]{1,15}$/).default("CBSE"),
    gradeId: z.coerce.number().int().refine((g) => (CONTENT_GRADES as readonly number[]).includes(g), "Choose a grade from 6 to 10"),
    subjectId: z.uuid("Choose a subject"),
    chapterMode: z.enum(["detect", "existing", "new"]),
    chapterId: z.uuid().optional(),
    newChapterNumber: z.coerce.number().int().min(1).max(60).optional(),
    newChapterTitle: z.string().trim().max(150).optional(),
    title: z.string().trim().min(3, "Give the document a title").max(200),
    description: z.string().trim().max(1000).optional(),
    documentType: z.enum(DOCUMENT_TYPES.map((d) => d.value) as [string, ...string[]]),
    mediaUrl: z
      .url({ protocol: /^https$/, error: "Enter the video's https:// link" })
      .max(500)
      .optional(),
    language: z.enum(["en", "hi"]),
    source: z.string().trim().min(2, "Say where the content comes from").max(300),
    license: z.string().trim().min(2, "State the licence or permission").max(300),
    authorized: z.literal(true, { error: "Confirm you are authorised to upload this content" }),
  })
  .superRefine((d, ctx) => {
    if (d.documentType === "video") {
      if (!d.mediaUrl) ctx.addIssue({ code: "custom", path: ["mediaUrl"], message: "Enter the video's link" });
      // A transcript has no chapter headings to detect, so it must be placed in a chapter.
      if (d.chapterMode === "detect") ctx.addIssue({ code: "custom", path: ["chapterMode"], message: "Choose the chapter this video explains" });
    }
    if (d.chapterMode === "existing" && !d.chapterId) ctx.addIssue({ code: "custom", path: ["chapterId"], message: "Choose a chapter" });
    if (d.chapterMode === "new") {
      if (!d.newChapterNumber) ctx.addIssue({ code: "custom", path: ["newChapterNumber"], message: "Enter the chapter number" });
      if (!d.newChapterTitle || d.newChapterTitle.length < 2)
        ctx.addIssue({ code: "custom", path: ["newChapterTitle"], message: "Enter the chapter title" });
    }
  });

export const prepareUploadSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("new"), document: newDocumentSchema, file: fileSchema }),
  z.object({
    kind: z.literal("version"),
    documentId: z.uuid(),
    changeNote: z.string().trim().max(500).optional(),
    authorized: z.literal(true, { error: "Confirm you are authorised to upload this content" }),
    file: fileSchema,
  }),
]);

export const finalizeUploadSchema = z.object({
  upload: prepareUploadSchema,
  versionId: z.uuid(),
});

export type PrepareUploadInput = z.infer<typeof prepareUploadSchema>;
export type NewDocumentInput = z.infer<typeof newDocumentSchema>;

export type UploadActionResult =
  | { ok: true; versionId: string; documentId?: string; path?: string; token?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[] | undefined>; duplicateOf?: { documentId: string; versionNumber: number } };

/** Storage path for an original: <board>/grade-<n>/<subject code>/<version id>/<safe file name>. */
export function contentStoragePath(boardCode: string, gradeId: number, subjectCode: string, versionId: string, fileName: string) {
  const dot = fileName.lastIndexOf(".");
  const base = (dot > 0 ? fileName.slice(0, dot) : fileName)
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80)
    .toLowerCase();
  const ext = dot > 0 ? fileName.slice(dot).toLowerCase() : "";
  return `${boardCode}/grade-${gradeId}/${subjectCode.toLowerCase()}/${versionId}/${base || "document"}${ext}`;
}

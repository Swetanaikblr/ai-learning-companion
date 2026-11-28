"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/database";
import { sniffMatchesMime } from "./ingestion/extract";
import { runContentIngestion } from "./ingestion/run";
import { CONTENT_BUCKET } from "./ingestion/supabase-repository";
import { sha256Hex } from "./ingestion/text";
import {
  contentStoragePath,
  finalizeUploadSchema,
  prepareUploadSchema,
  type PrepareUploadInput,
  type UploadActionResult,
} from "./schema";

type Admin = ReturnType<typeof createAdminClient>;

function fail(error: string, extra: Partial<Extract<UploadActionResult, { ok: false }>> = {}): UploadActionResult {
  return { ok: false, error, ...extra };
}

/** Resolves where a file goes and checks the curriculum references belong together. */
async function resolveTarget(admin: Admin, input: PrepareUploadInput) {
  const academic = admin.schema("academic");
  if (input.kind === "version") {
    const { data: doc } = await academic
      .from("content_documents")
      .select("id, board_code, grade_id, subject_id, archived_at, subjects!content_documents_subject_fkey(code)")
      .eq("id", input.documentId)
      .maybeSingle();
    if (!doc) return { error: "That document no longer exists." } as const;
    if (doc.archived_at) return { error: "Restore the document before uploading a new version." } as const;
    return { boardCode: doc.board_code, gradeId: doc.grade_id, subjectCode: doc.subjects?.code ?? "subject", documentId: doc.id } as const;
  }

  const d = input.document;
  const { data: subject } = await academic
    .from("subjects")
    .select("id, code, grade_id, board_code")
    .eq("id", d.subjectId)
    .maybeSingle();
  if (!subject || subject.grade_id !== d.gradeId || subject.board_code !== d.boardCode) {
    return { error: "The subject does not belong to the selected board and grade." } as const;
  }
  if (d.chapterMode === "existing") {
    const { data: chapter } = await academic.from("chapters").select("subject_id").eq("id", d.chapterId!).maybeSingle();
    if (!chapter || chapter.subject_id !== subject.id) return { error: "The chapter does not belong to the selected subject." } as const;
  }
  return { boardCode: subject.board_code, gradeId: subject.grade_id, subjectCode: subject.code, documentId: null } as const;
}

async function findDuplicate(admin: Admin, sha256: string) {
  const { data } = await admin
    .schema("academic")
    .from("content_versions")
    .select("document_id, version_number")
    .eq("file_sha256", sha256)
    .neq("status", "failed")
    .limit(1)
    .maybeSingle();
  return data ? { documentId: data.document_id, versionNumber: data.version_number } : null;
}

/**
 * Step 1 of an upload: validate, reject duplicates by file hash, and return a
 * one-time signed URL so the browser uploads straight to private storage
 * (large PDFs never pass through a server function body limit).
 */
export async function prepareContentUpload(raw: unknown): Promise<UploadActionResult> {
  await requireAdmin();
  const parsed = prepareUploadSchema.safeParse(raw);
  if (!parsed.success) {
    // Key errors by the field name the form uses ("title"), not the nested path ("document.title").
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path.at(-1) ?? "form");
      (fieldErrors[key] ??= []).push(issue.message);
    }
    const count = Object.keys(fieldErrors).length;
    return fail(count === 1 ? Object.values(fieldErrors)[0][0] : `Please fix the ${count} highlighted fields.`, { fieldErrors });
  }
  const input = parsed.data;
  const admin = createAdminClient();

  const target = await resolveTarget(admin, input);
  if ("error" in target) return fail(target.error ?? "Invalid upload target.");

  const duplicate = await findDuplicate(admin, input.file.sha256);
  if (duplicate) {
    return fail(`This exact file is already in the repository (version ${duplicate.versionNumber}).`, { duplicateOf: duplicate });
  }

  const versionId = randomUUID();
  const path = contentStoragePath(target.boardCode, target.gradeId, target.subjectCode, versionId, input.file.fileName);
  const { data, error } = await admin.storage.from(CONTENT_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return fail(`Could not start the upload: ${error?.message ?? "unknown error"}`);
  return { ok: true, versionId, path: data.path, token: data.token };
}

/**
 * Step 2: verify the stored file (size, hash, file signature), register the
 * document/version, and start ingestion in the background.
 */
export async function finalizeContentUpload(raw: unknown): Promise<UploadActionResult> {
  const { userId } = await requireAdmin();
  const parsed = finalizeUploadSchema.safeParse(raw);
  if (!parsed.success) return fail("The upload request was invalid. Start again.");
  const { upload, versionId } = parsed.data;
  const admin = createAdminClient();
  const academic = admin.schema("academic");

  const target = await resolveTarget(admin, upload);
  if ("error" in target) return fail(target.error ?? "Invalid upload target.");
  const path = contentStoragePath(target.boardCode, target.gradeId, target.subjectCode, versionId, upload.file.fileName);
  const removeObject = () => admin.storage.from(CONTENT_BUCKET).remove([path]);

  const { data: blob, error: downloadError } = await admin.storage.from(CONTENT_BUCKET).download(path);
  if (downloadError || !blob) return fail("The file did not arrive in storage. Try the upload again.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.byteLength !== upload.file.sizeBytes || sha256Hex(bytes) !== upload.file.sha256) {
    await removeObject();
    return fail("The stored file does not match the selected file. Try the upload again.");
  }
  if (!sniffMatchesMime(bytes, upload.file.mimeType)) {
    await removeObject();
    return fail("The file's contents do not match its type (for example a renamed file).");
  }

  let chapterId: string | null = null;
  if (upload.kind === "new" && upload.document.chapterMode === "existing") chapterId = upload.document.chapterId ?? null;
  if (upload.kind === "new" && upload.document.chapterMode === "new") {
    const d = upload.document;
    const { error } = await academic
      .from("chapters")
      .upsert({ subject_id: d.subjectId, chapter_number: d.newChapterNumber!, title: d.newChapterTitle! }, {
        onConflict: "subject_id,chapter_number",
        ignoreDuplicates: true,
      });
    if (error) return fail(`Could not create the chapter: ${error.message}`);
    const { data: chapter } = await academic
      .from("chapters")
      .select("id")
      .eq("subject_id", d.subjectId)
      .eq("chapter_number", d.newChapterNumber!)
      .single();
    chapterId = chapter?.id ?? null;
  }

  const documentPayload =
    upload.kind === "new"
      ? {
          board_code: upload.document.boardCode,
          grade_id: upload.document.gradeId,
          subject_id: upload.document.subjectId,
          chapter_id: chapterId,
          title: upload.document.title,
          description: upload.document.description ?? "",
          document_type: upload.document.documentType,
          language: upload.document.language,
          source: upload.document.source,
          license: upload.document.license,
        }
      : {};

  const { data: version, error } = await academic.rpc("register_content_version", {
    p_version_id: versionId,
    p_document_id: (upload.kind === "version" ? upload.documentId : null) as unknown as string,
    p_document: documentPayload as Json,
    p_file: {
      storage_path: path,
      file_name: upload.file.fileName,
      mime_type: upload.file.mimeType,
      size_bytes: upload.file.sizeBytes,
      sha256: upload.file.sha256,
      change_note: upload.kind === "version" ? (upload.changeNote ?? "") : "Initial upload",
    } as Json,
    p_uploaded_by: userId,
  });

  if (error || !version) {
    await removeObject();
    const match = /DUPLICATE_UPLOAD:([0-9a-f-]+):(\d+)/.exec(error?.message ?? "");
    if (match) {
      return fail(`This exact file is already in the repository (version ${match[2]}).`, {
        duplicateOf: { documentId: match[1], versionNumber: Number(match[2]) },
      });
    }
    return fail(`Could not register the upload: ${error?.message ?? "unknown error"}`);
  }

  if (upload.kind === "new" && upload.document.documentType === "video" && upload.document.mediaUrl) {
    await academic.from("content_documents").update({ media_url: upload.document.mediaUrl }).eq("id", version.document_id);
  }

  await academic.from("ingestion_logs").insert({
    version_id: versionId,
    level: "info",
    stage: "upload",
    message: `Uploaded ${upload.file.fileName}`,
    details: { size_bytes: upload.file.sizeBytes, sha256: upload.file.sha256, uploaded_by: userId },
  });

  after(() => runContentIngestion(versionId).catch((e) => console.error("[content-ingestion]", versionId, e)));
  revalidatePath("/admin/content");
  return { ok: true, versionId, documentId: version.document_id };
}

const idSchema = z.uuid();

export async function retryContentVersion(versionId: string) {
  await requireAdmin();
  if (!idSchema.safeParse(versionId).success) return { ok: false, error: "Invalid version." };
  const { data: version } = await createAdminClient()
    .schema("academic")
    .from("content_versions")
    .select("status, started_at, document_id")
    .eq("id", versionId)
    .maybeSingle();
  if (!version) return { ok: false, error: "Version not found." };
  const stuck = version.status === "processing" && version.started_at && Date.now() - Date.parse(version.started_at) > 15 * 60_000;
  if (version.status !== "failed" && version.status !== "pending" && !stuck) {
    return { ok: false, error: "Only failed, queued or stuck versions can be retried." };
  }
  after(() => runContentIngestion(versionId).catch((e) => console.error("[content-ingestion]", versionId, e)));
  revalidatePath(`/admin/content/${version.document_id}`);
  return { ok: true };
}

export async function makeVersionCurrent(documentId: string, versionId: string) {
  await requireAdmin();
  if (!idSchema.safeParse(documentId).success || !idSchema.safeParse(versionId).success) return { ok: false, error: "Invalid version." };
  const { error } = await createAdminClient()
    .schema("academic")
    .rpc("set_current_content_version", { p_document_id: documentId, p_version_id: versionId });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/admin/content/${documentId}`);
  revalidatePath("/admin/content");
  return { ok: true };
}

export async function setDocumentArchived(documentId: string, archived: boolean) {
  await requireAdmin();
  if (!idSchema.safeParse(documentId).success) return { ok: false, error: "Invalid document." };
  const { error } = await createAdminClient()
    .schema("academic")
    .from("content_documents")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", documentId);
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/admin/content/${documentId}`);
  revalidatePath("/admin/content");
  return { ok: true };
}

/** Short-lived link to the private original (admins only). */
export async function getOriginalDownloadUrl(versionId: string) {
  await requireAdmin();
  if (!idSchema.safeParse(versionId).success) return { ok: false as const, error: "Invalid version." };
  const admin = createAdminClient();
  const { data: version } = await admin
    .schema("academic")
    .from("content_versions")
    .select("storage_path, file_name")
    .eq("id", versionId)
    .maybeSingle();
  if (!version) return { ok: false as const, error: "Version not found." };
  const { data, error } = await admin.storage
    .from(CONTENT_BUCKET)
    .createSignedUrl(version.storage_path, 60, { download: version.file_name });
  if (error || !data) return { ok: false as const, error: error?.message ?? "Could not create a link." };
  return { ok: true as const, url: data.signedUrl };
}

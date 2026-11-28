import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/database";
import type { ContentRepository, ContentStorage, OutlineIds, VersionContext } from "./types";

export const CONTENT_BUCKET = "academic-content";

type Admin = ReturnType<typeof createAdminClient>;

function check<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
}

function required<T>(result: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  const data = check(result, what);
  if (data === null || data === undefined) throw new Error(`${what}: not found`);
  return data;
}

/**
 * Pipeline persistence on Supabase. Uses the secret-key client (bypasses RLS):
 * callers must have verified the user is a platform admin, or be a trusted job.
 */
export function createSupabaseContentRepository(admin: Admin = createAdminClient()): ContentRepository {
  const academic = admin.schema("academic");

  return {
    async startVersion(versionId) {
      const version = check(await academic.rpc("start_content_version", { p_version_id: versionId }), "Start version");
      if (!version || !version.id) return null;

      const doc = required(
        await academic
          .from("content_documents")
          .select("id, title, language, board_code, grade_id, subject_id, chapter_id, topic_id")
          .eq("id", version.document_id)
          .single(),
        "Load document",
      );
      const [subject, grade, chapter, topic] = await Promise.all([
        academic.from("subjects").select("name").eq("id", doc.subject_id).single(),
        academic.from("grades").select("name").eq("id", doc.grade_id).single(),
        doc.chapter_id
          ? academic.from("chapters").select("id, chapter_number, title").eq("id", doc.chapter_id).single()
          : Promise.resolve({ data: null, error: null }),
        doc.topic_id
          ? academic.from("topics").select("id, topic_number, title").eq("id", doc.topic_id).single()
          : Promise.resolve({ data: null, error: null }),
      ]);

      const ctx: VersionContext = {
        versionId: version.id,
        documentId: doc.id,
        versionNumber: version.version_number,
        storagePath: version.storage_path,
        fileName: version.file_name,
        mimeType: version.mime_type,
        sizeBytes: version.size_bytes,
        fileSha256: version.file_sha256,
        boardCode: doc.board_code,
        gradeId: doc.grade_id,
        gradeName: required(grade, "Load grade").name,
        subjectId: doc.subject_id,
        subjectName: required(subject, "Load subject").name,
        documentTitle: doc.title,
        language: doc.language,
        chapter: chapter.data ? { id: chapter.data.id, number: chapter.data.chapter_number, title: chapter.data.title } : null,
        topic: topic.data ? { id: topic.data.id, number: topic.data.topic_number, title: topic.data.title } : null,
      };
      return ctx;
    },

    async setStage(versionId, stage) {
      check(await academic.rpc("set_content_version_stage", { p_version_id: versionId, p_stage: stage }), "Set stage");
    },

    async findReadyVersionWithText(textSha256, excludeVersionId) {
      const row = check(
        await academic
          .from("content_versions")
          .select("document_id, version_number, content_documents!content_versions_document_id_fkey(title)")
          .eq("text_sha256", textSha256)
          .eq("status", "ready")
          .neq("id", excludeVersionId)
          .limit(1)
          .maybeSingle(),
        "Check duplicate content",
      );
      if (!row) return null;
      return { documentId: row.document_id, versionNumber: row.version_number, documentTitle: row.content_documents?.title ?? "another document" };
    },

    async ensureOutline(versionId, outline) {
      const ids = check(
        await academic.rpc("ensure_content_outline", { p_version_id: versionId, p_outline: outline as unknown as Json }),
        "Save chapters and topics",
      );
      return ids as unknown as OutlineIds;
    },

    async insertChunks(rows) {
      check(await academic.from("content_chunks").insert(rows.map((r) => ({ ...r, metadata: r.metadata as Json }))), "Store chunks");
    },

    async completeVersion(versionId, stats) {
      check(
        await academic.rpc("complete_content_version", { p_version_id: versionId, p_stats: stats as unknown as Json }),
        "Publish version",
      );
    },

    async failVersion(versionId, stage, message) {
      check(await academic.rpc("fail_content_version", { p_version_id: versionId, p_stage: stage, p_message: message }), "Mark failed");
    },

    async log(versionId, level, stage, message, details = {}) {
      const { error } = await academic
        .from("ingestion_logs")
        .insert({ version_id: versionId, level, stage, message, details: JSON.parse(JSON.stringify(details)) as Json });
      if (error) console.error("[content-ingestion] log write failed", error.message);
    },
  };
}

export function createSupabaseContentStorage(admin: Admin = createAdminClient()): ContentStorage {
  return {
    async download(path) {
      const { data, error } = await admin.storage.from(CONTENT_BUCKET).download(path);
      if (error || !data) throw new Error(`Could not download the original file: ${error?.message ?? "not found"}`);
      return new Uint8Array(await data.arrayBuffer());
    },
  };
}

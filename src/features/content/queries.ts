import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AcademicTables } from "@/types/database";
import { CONTENT_GRADES } from "./schema";

/*
 * Read models for the admin content screens. They use the secret-key client,
 * so call them only after requireAdmin().
 */

function academic() {
  return createAdminClient().schema("academic");
}

function must<T>(result: { data: T | null; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data as T;
}

export type CatalogSubject = Pick<AcademicTables<"subjects">, "id" | "grade_id" | "board_code" | "code" | "name">;
export type CatalogChapter = Pick<AcademicTables<"chapters">, "id" | "subject_id" | "chapter_number" | "title">;
export type CatalogTopic = Pick<AcademicTables<"topics">, "id" | "chapter_id" | "topic_number" | "title">;

/** Boards, grades 6-10, subjects, chapters and topics for pickers. */
export async function getCatalog() {
  const a = academic();
  const [boards, grades, subjects, chapters, topics] = await Promise.all([
    a.from("boards").select("code, name").eq("is_active", true).order("code"),
    a.from("grades").select("id, name").in("id", [...CONTENT_GRADES]).order("id"),
    a.from("subjects").select("id, grade_id, board_code, code, name").eq("is_active", true).order("grade_id").order("display_order"),
    a.from("chapters").select("id, subject_id, chapter_number, title").order("chapter_number"),
    a.from("topics").select("id, chapter_id, topic_number, title").order("topic_number"),
  ]);
  return {
    boards: must(boards, "Load boards"),
    grades: must(grades, "Load grades"),
    subjects: must(subjects, "Load subjects") as CatalogSubject[],
    chapters: must(chapters, "Load chapters") as CatalogChapter[],
    topics: must(topics, "Load topics") as CatalogTopic[],
  };
}
export type Catalog = Awaited<ReturnType<typeof getCatalog>>;

const DOCUMENT_LIST_SELECT = `
  id, title, board_code, grade_id, subject_id, chapter_id, document_type, language, status, archived_at,
  current_version_id, created_at, updated_at,
  subjects!content_documents_subject_fkey(name, code),
  chapters!content_documents_chapter_fkey(chapter_number, title),
  content_versions!content_versions_document_id_fkey(id, version_number, status, stage, chunk_count, page_count, ocr_page_count, error_message, created_at)
`;

export interface DocumentFilters {
  gradeId?: number;
  subjectId?: string;
  status?: "ready" | "processing" | "failed" | "pending" | "archived";
  q?: string;
}

export async function listDocuments(filters: DocumentFilters) {
  let query = academic().from("content_documents").select(DOCUMENT_LIST_SELECT).order("grade_id").order("updated_at", { ascending: false }).limit(200);
  if (filters.gradeId) query = query.eq("grade_id", filters.gradeId);
  if (filters.subjectId) query = query.eq("subject_id", filters.subjectId);
  if (filters.status === "archived") query = query.not("archived_at", "is", null);
  else {
    query = query.is("archived_at", null);
    if (filters.status) query = query.eq("status", filters.status);
  }
  if (filters.q) query = query.ilike("title", `%${filters.q.replace(/[%_,()]/g, " ")}%`);
  const rows = must(await query, "Load documents") ?? [];
  return rows.map((doc) => {
    const versions = [...(doc.content_versions ?? [])].sort((a, b) => b.version_number - a.version_number);
    return { ...doc, latest: versions[0] ?? null, current: versions.find((v) => v.id === doc.current_version_id) ?? null, versionCount: versions.length };
  });
}
export type DocumentListItem = Awaited<ReturnType<typeof listDocuments>>[number];

/** Per-grade totals for the overview cards. */
export async function getRepositoryOverview() {
  const a = academic();
  const [docs, versions] = await Promise.all([
    a.from("content_documents").select("id, grade_id, status, archived_at, current_version_id"),
    a.from("content_versions").select("id, document_id, status, chunk_count"),
  ]);
  const documentRows = must(docs, "Load overview") ?? [];
  const versionRows = must(versions, "Load overview") ?? [];
  const docById = new Map(documentRows.map((d) => [d.id, d]));
  return CONTENT_GRADES.map((gradeId) => {
    const gradeDocs = documentRows.filter((d) => d.grade_id === gradeId && !d.archived_at);
    // Archived documents are out of the library, so their old failures no longer need attention.
    const gradeVersions = versionRows.filter((v) => {
      const doc = docById.get(v.document_id);
      return doc?.grade_id === gradeId && !doc.archived_at;
    });
    return {
      gradeId,
      documents: gradeDocs.length,
      live: gradeDocs.filter((d) => d.current_version_id).length,
      processing: gradeVersions.filter((v) => v.status === "processing" || v.status === "pending").length,
      failed: gradeVersions.filter((v) => v.status === "failed").length,
      chunks: gradeVersions
        .filter((v) => docById.get(v.document_id)?.current_version_id === v.id)
        .reduce((n, v) => n + (v.chunk_count ?? 0), 0),
    };
  });
}

export async function getDocumentDetail(documentId: string, selectedVersionId?: string) {
  const a = academic();
  const docResult = await a
      .from("content_documents")
      .select("*, subjects!content_documents_subject_fkey(name, code), chapters!content_documents_chapter_fkey(chapter_number, title), topics!content_documents_topic_fkey(topic_number, title)")
      .eq("id", documentId)
      .maybeSingle();
  if (docResult.error) throw new Error(`Load document: ${docResult.error.message}`);
  const doc = docResult.data;
  if (!doc) return null;

  const versionRows = must(
    await a
      .from("content_versions")
      .select("*")
      .eq("document_id", documentId)
      .order("version_number", { ascending: false }),
    "Load versions",
  ) ?? [];
  // Processing for 15+ minutes means the background run died; such versions can be retried.
  const staleBefore = Date.now() - 15 * 60_000;
  const versions = versionRows.map((v) => ({
    ...v,
    stuck: v.status === "processing" && v.started_at !== null && Date.parse(v.started_at) < staleBefore,
  }));
  const selected = versions.find((v) => v.id === selectedVersionId) ?? versions.find((v) => v.id === doc.current_version_id) ?? versions[0] ?? null;

  const [logs, chunks, grade] = await Promise.all([
    selected
      ? a.from("ingestion_logs").select("*").eq("version_id", selected.id).order("id").limit(300)
      : Promise.resolve({ data: [], error: null }),
    selected
      ? a
          .from("content_chunks")
          .select("id, chunk_index, heading, page_start, page_end, token_count, content, metadata, chapters!content_chunks_chapter_fkey(chapter_number, title), topics!content_chunks_topic_fkey(topic_number, title)")
          .eq("version_id", selected.id)
          .order("chunk_index")
          .limit(60)
      : Promise.resolve({ data: [], error: null }),
    a.from("grades").select("name").eq("id", doc.grade_id).single(),
  ]);

  return {
    document: doc,
    gradeName: grade.data?.name ?? `Class ${doc.grade_id}`,
    versions,
    selected,
    logs: must(logs, "Load logs") ?? [],
    chunks: must(chunks, "Load chunks") ?? [],
  };
}
export type DocumentDetail = NonNullable<Awaited<ReturnType<typeof getDocumentDetail>>>;

/** Video links, newest chapters first, for the admin Videos page. */
export async function listVideoLinks(filter: { gradeId?: number; includeArchived?: boolean } = {}) {
  let query = academic()
    .from("video_links")
    .select("id, grade_id, url, title, start_seconds, language, source, license, archived_at, created_at, subjects!video_links_subject_fkey(name), chapters!video_links_chapter_fkey(chapter_number, title), topics!video_links_topic_fkey(topic_number, title)")
    .order("grade_id")
    .order("created_at", { ascending: false })
    .limit(500);
  if (filter.gradeId) query = query.eq("grade_id", filter.gradeId);
  if (!filter.includeArchived) query = query.is("archived_at", null);
  return must(await query, "Load video links") ?? [];
}

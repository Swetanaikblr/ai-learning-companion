import "server-only";
import { embed, toPgVector } from "@/lib/embeddings/voyage";
import { getServerEnv } from "@/lib/env/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";

const academicClient = () => createAdminClient().schema("academic");
type Academic = ReturnType<typeof academicClient>;
export type ContentSearchResult = Database["academic"]["Functions"]["search_content"]["Returns"][number];
export type ChapterContentRow = Database["academic"]["Functions"]["get_chapter_content"]["Returns"][number];

export interface ContentScope {
  /** Required: retrieval never crosses grades. */
  gradeId: number;
  boardCode?: string;
  subjectId?: string | null;
  chapterId?: string | null;
  topicId?: string | null;
}

export interface SearchOptions extends ContentScope {
  query: string;
  limit?: number;
  minSimilarity?: number;
  /** "hybrid" (default) uses embeddings when Voyage is configured, else keywords only. */
  mode?: "hybrid" | "keyword";
}

/**
 * Searches the shared CBSE repository within one grade (and optionally subject,
 * chapter, topic). Always pass a grade taken from trusted data (the child's
 * profile, an admin's explicit filter), never free text from a prompt.
 */
export async function searchContent(academic: Academic, options: SearchOptions) {
  if (!Number.isInteger(options.gradeId)) throw new Error("searchContent requires a grade");
  const query = options.query.trim();
  if (!query) return { results: [] as ContentSearchResult[], mode: "keyword" as const };

  const useVectors = options.mode !== "keyword" && Boolean(getServerEnv().VOYAGE_API_KEY);
  const [embedding] = useVectors ? await embed([query], "query") : [undefined];

  const { data, error } = await academic.rpc("search_content", {
    p_grade_id: options.gradeId,
    query_embedding: embedding ? toPgVector(embedding) : undefined,
    query_text: query,
    p_board_code: options.boardCode ?? "CBSE",
    p_subject_id: options.subjectId ?? undefined,
    p_chapter_id: options.chapterId ?? undefined,
    p_topic_id: options.topicId ?? undefined,
    match_count: options.limit ?? 8,
    min_similarity: options.minSimilarity ?? 0,
  });
  if (error) throw new Error(`Content search failed: ${error.message}`);
  return { results: data ?? [], mode: useVectors ? ("hybrid" as const) : ("keyword" as const) };
}

/** The exact content of a chapter (or one topic) in reading order, with page references. */
export async function getChapterContent(academic: Academic, scope: ContentScope & { chapterId: string }) {
  const { data, error } = await academic.rpc("get_chapter_content", {
    p_grade_id: scope.gradeId,
    p_chapter_id: scope.chapterId,
    p_topic_id: scope.topicId ?? undefined,
    p_board_code: scope.boardCode ?? "CBSE",
  });
  if (error) throw new Error(`Chapter lookup failed: ${error.message}`);
  return data ?? [];
}

/**
 * Retrieval for a child: grade and board come from the child's profile, so a
 * child can only ever receive content for their own grade.
 */
export async function retrieveForChild(
  childId: string,
  request: { query?: string; subjectId?: string; chapterId?: string; topicId?: string; limit?: number },
) {
  const admin = createAdminClient();
  const { data: child, error } = await admin.from("child_profiles").select("grade_id, board").eq("id", childId).single();
  if (error || !child?.grade_id) throw new Error("Child profile has no grade");
  const academic = academicClient();
  const scope = { gradeId: child.grade_id, boardCode: child.board, subjectId: request.subjectId, chapterId: request.chapterId, topicId: request.topicId };

  if (request.chapterId && !request.query) {
    return { kind: "chapter" as const, rows: await getChapterContent(academic, { ...scope, chapterId: request.chapterId }) };
  }
  const { results } = await searchContent(academic, { ...scope, query: request.query ?? "", limit: request.limit });
  return { kind: "search" as const, rows: results };
}

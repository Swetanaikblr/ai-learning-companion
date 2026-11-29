import "server-only";
import type { BookExcerpt } from "@/features/tutor/prompt";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";
import { kindLabel, searchTerms } from "./text";

type ChildRow = Database["public"]["Tables"]["child_profiles"]["Row"];

/**
 * Passages from the child's own study materials (uploaded by their parents)
 * that match the question, as tutor excerpts of kind "notes". Kids mode uses the
 * admin client, so the query is scoped to this child's family and documents.
 */
export async function findFamilyNotes(child: ChildRow, question: string, limit = 3): Promise<BookExcerpt[]> {
  const terms = searchTerms(question);
  if (!terms.length) return [];
  const { data, error } = await createAdminClient()
    .from("family_document_chunks")
    .select("id, content, family_documents!inner(title, document_type, child_id, status, collection)")
    .eq("family_id", child.family_id)
    .eq("family_documents.child_id", child.id)
    .eq("family_documents.status", "ready")
    .textSearch("fts", terms.join(" | "), { config: "english" })
    .limit(40);
  if (error) {
    console.warn("[materials] notes search failed:", error.message);
    return [];
  }
  // Best first: the passages that contain the most of the question's words.
  const scored = (data ?? [])
    .map((row) => {
      const text = row.content.toLowerCase();
      return { row, score: terms.reduce((n, t) => n + (text.includes(t) ? 1 : 0), 0) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return scored.map(({ row }) => {
    const doc = row.family_documents as unknown as { title: string; document_type: string; collection: string | null };
    return {
      chunk_id: `notes:${row.id}`,
      document_title: `${doc.title}${doc.collection ? ` (${doc.collection})` : ""} · ${kindLabel(doc.document_type)}`,
      document_type: "notes",
      subject_name: "",
      chapter_number: null,
      chapter_title: null,
      topic_number: null,
      topic_title: null,
      page_start: null,
      page_end: null,
      content: row.content.slice(0, 1600),
    };
  });
}

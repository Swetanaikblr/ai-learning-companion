import "server-only";
import type { BookExcerpt } from "@/features/tutor/prompt";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";
import { keyTerms, kindLabel, searchTerms } from "./text";

type ChildRow = Database["public"]["Tables"]["child_profiles"]["Row"];

/**
 * Passages from the child's own study materials (uploaded by their parents)
 * that match the question, as tutor excerpts of kind "notes". Kids mode uses the
 * admin client, so the query is scoped to this child's family and documents.
 */
export async function findFamilyNotes(child: ChildRow, question: string, limit = 3, subjectId?: string | null): Promise<BookExcerpt[]> {
  const terms = searchTerms(question);
  if (!terms.length) return [];
  const { data, error } = await createAdminClient()
    .from("family_document_chunks")
    .select("id, content, family_documents!inner(title, document_type, child_id, status, collection, subject_id)")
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
      const doc = row.family_documents as unknown as { subject_id: string | null };
      // Notes for the subject being studied come first.
      return { row, score: terms.reduce((n, t) => n + (text.includes(t) ? 1 : 0), 0) + (subjectId && doc.subject_id === subjectId ? 2 : 0) };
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

/**
 * The child's school notes for a textbook page being studied: notes tagged with
 * this chapter, or with this subject and matching the page's key words.
 */
export async function notesForPage(child: ChildRow, chapterId: string, pageText: string, maxChars = 2400) {
  const admin = createAdminClient();
  const { data: chapter } = await admin.schema("academic").from("chapters").select("subject_id").eq("id", chapterId).maybeSingle();
  const terms = keyTerms(pageText);
  if (!terms.length) return "";
  const { data } = await admin
    .from("family_document_chunks")
    .select("content, family_documents!inner(title, child_id, status, chapter_id, subject_id)")
    .eq("family_id", child.family_id)
    .eq("family_documents.child_id", child.id)
    .eq("family_documents.status", "ready")
    .or(chapter?.subject_id ? `chapter_id.eq.${chapterId},subject_id.eq.${chapter.subject_id}` : `chapter_id.eq.${chapterId}`, { referencedTable: "family_documents" })
    .textSearch("fts", terms.join(" | "), { config: "english" })
    .limit(20);
  const scored = (data ?? [])
    .map((row) => {
      const doc = row.family_documents as unknown as { title: string; chapter_id: string | null };
      const text = row.content.toLowerCase();
      return { row, doc, score: terms.filter((t) => text.includes(t)).length + (doc.chapter_id === chapterId ? 3 : 0) };
    })
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score);
  let out = "";
  for (const { row, doc } of scored) {
    const piece = `<note from="${doc.title.replace(/"/g, "'")}">\n${row.content.trim()}\n</note>\n`;
    if (out.length + piece.length > maxChars) break;
    out += piece;
  }
  return out.trim();
}

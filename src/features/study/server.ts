import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";
import { buildStudyPages, type ChapterChunk } from "./pages";

type ChildRow = Database["public"]["Tables"]["child_profiles"]["Row"];

/**
 * Chapters of the child's own class that have a textbook in the library,
 * grouped by subject. Kids mode uses the admin client, so the grade always
 * comes from the verified child profile.
 */
export async function listStudyChapters(child: ChildRow) {
  if (!child.grade_id) return [];
  const academic = createAdminClient().schema("academic");
  const [{ data: subjects }, { data: chunks }] = await Promise.all([
    academic
      .from("subjects")
      .select("id, name, display_order, chapters(id, chapter_number, title)")
      .eq("grade_id", child.grade_id)
      .eq("board_code", child.board)
      .order("display_order"),
    academic.from("content_chunks").select("chapter_id").eq("grade_id", child.grade_id).eq("board_code", child.board).not("page_start", "is", null).limit(10000),
  ]);
  const withContent = new Set((chunks ?? []).map((c) => c.chapter_id).filter(Boolean));
  return (subjects ?? [])
    .map((s) => ({
      id: s.id,
      name: s.name,
      chapters: (s.chapters ?? []).filter((c) => withContent.has(c.id)).sort((a, b) => a.chapter_number - b.chapter_number),
    }))
    .filter((s) => s.chapters.length);
}

/** One chapter of the child's class as book pages, or null if it isn't theirs or has no book. */
export async function getStudyChapter(child: ChildRow, chapterId: string) {
  if (!child.grade_id) return null;
  const academic = createAdminClient().schema("academic");
  const { data: rows, error } = await academic.rpc("get_chapter_content", {
    p_grade_id: child.grade_id,
    p_chapter_id: chapterId,
    p_board_code: child.board,
  });
  if (error || !rows?.length) return null;
  const pages = buildStudyPages(rows as ChapterChunk[]);
  if (!pages.length) return null;
  const { data: chapter } = await academic.from("chapters").select("chapter_number, title, subjects(name)").eq("id", chapterId).maybeSingle();
  return {
    id: chapterId,
    number: chapter?.chapter_number ?? rows[0].chapter_number,
    title: chapter?.title ?? rows[0].chapter_title,
    subject: (chapter?.subjects as { name: string } | null)?.name ?? "",
    pages,
  };
}

export type StudyChapter = NonNullable<Awaited<ReturnType<typeof getStudyChapter>>>;

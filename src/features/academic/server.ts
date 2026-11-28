import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { AcademicTables } from "@/types/database";

export type Grade = AcademicTables<"grades">;
export type Subject = AcademicTables<"subjects">;
export type Chapter = AcademicTables<"chapters">;
export type Topic = AcademicTables<"topics">;

/** Read-only access to the shared CBSE content repository (schema `academic`). */
async function academic() {
  return (await createClient()).schema("academic");
}

export async function listGrades(): Promise<Grade[]> {
  const { data, error } = await (await academic()).from("grades").select("*").eq("is_active", true).order("id");
  if (error) throw new Error(`Failed to load grades: ${error.message}`);
  return data;
}

export async function listSubjects(gradeId: number): Promise<Subject[]> {
  const { data, error } = await (await academic())
    .from("subjects")
    .select("*")
    .eq("grade_id", gradeId)
    .eq("is_active", true)
    .order("display_order");
  if (error) throw new Error(`Failed to load subjects: ${error.message}`);
  return data;
}

/** Chapters of a subject with their topics, in curriculum order. */
export async function getSyllabus(subjectId: string) {
  const { data, error } = await (await academic())
    .from("chapters")
    .select("*, topics(*)")
    .eq("subject_id", subjectId)
    .eq("is_active", true)
    .order("chapter_number")
    .order("topic_number", { referencedTable: "topics" });
  if (error) throw new Error(`Failed to load syllabus: ${error.message}`);
  return data;
}

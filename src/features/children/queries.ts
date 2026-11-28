import "server-only";
import type { ParentContext } from "@/lib/auth/parent";
import type { AcademicTables, Tables } from "@/types/database";

type Supabase = ParentContext["supabase"];

export type SubjectOption = Pick<AcademicTables<"subjects">, "id" | "grade_id" | "code" | "name">;

/** All active subjects for grades 6-10, for the subject picker. */
export async function listSubjectOptions(supabase: Supabase): Promise<SubjectOption[]> {
  const { data, error } = await supabase
    .schema("academic")
    .from("subjects")
    .select("id, grade_id, code, name")
    .eq("is_active", true)
    .order("grade_id")
    .order("display_order");
  if (error) throw new Error(`Failed to load subjects: ${error.message}`);
  return data;
}

export interface ChildSummary extends Tables<"child_profiles"> {
  hasPin: boolean;
  lockedUntil: string | null;
  subjectCount: number;
}

export async function listChildren(supabase: Supabase, familyId: string): Promise<ChildSummary[]> {
  const [children, pins, subjects] = await Promise.all([
    supabase.from("child_profiles").select("*").eq("family_id", familyId).eq("is_active", true).order("created_at"),
    supabase.rpc("get_child_pin_status"),
    supabase.from("child_subjects").select("child_id"),
  ]);
  if (children.error) throw new Error(`Failed to load children: ${children.error.message}`);

  const pinByChild = new Map((pins.data ?? []).map((p) => [p.child_id, p]));
  const subjectCounts = new Map<string, number>();
  for (const row of subjects.data ?? []) subjectCounts.set(row.child_id, (subjectCounts.get(row.child_id) ?? 0) + 1);

  return children.data.map((child) => ({
    ...child,
    hasPin: pinByChild.get(child.id)?.has_pin ?? false,
    lockedUntil: pinByChild.get(child.id)?.locked_until ?? null,
    subjectCount: subjectCounts.get(child.id) ?? 0,
  }));
}

export async function getChildDetail(supabase: Supabase, familyId: string, childId: string) {
  const { data: child } = await supabase
    .from("child_profiles")
    .select("*")
    .eq("id", childId)
    .eq("family_id", familyId)
    .maybeSingle();
  if (!child) return null;

  const [preferences, subjects, timetable, interests, pins] = await Promise.all([
    supabase.from("child_preferences").select("*").eq("child_id", childId).single(),
    supabase.from("child_subjects").select("subject_id").eq("child_id", childId),
    supabase
      .from("timetable_entries")
      .select("*")
      .eq("child_id", childId)
      .eq("is_active", true)
      .order("day_of_week")
      .order("start_time"),
    supabase.from("child_interests").select("interest, category").eq("child_id", childId).order("created_at"),
    supabase.rpc("get_child_pin_status"),
  ]);

  const pin = (pins.data ?? []).find((p) => p.child_id === childId);
  return {
    child,
    preferences: preferences.data,
    subjectIds: (subjects.data ?? []).map((s) => s.subject_id),
    timetable: timetable.data ?? [],
    interests: interests.data ?? [],
    hasPin: pin?.has_pin ?? false,
    lockedUntil: pin?.locked_until ?? null,
  };
}

export type ChildDetail = NonNullable<Awaited<ReturnType<typeof getChildDetail>>>;

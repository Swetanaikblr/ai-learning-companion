import "server-only";
import { getStudyChapter, listStudyChapters } from "@/features/study/server";
import { streamChat } from "@/lib/ai/chat";
import type { ParentContext } from "@/lib/auth/parent";
import type { Json } from "@/types/database";
import { materialText } from "@/features/materials/server";
import { buildPaperPrompt, marksPlan, paperSource, parsePaper, type Paper, type PaperQuestion } from "./paper";
import { UPLOAD_MINUTES } from "./marking";
import type { PaperMeta } from "./pdf";

/*
 * Testing buddy, parent side. Everything runs with the parent's own Supabase
 * client, so row-level security limits it to their own children; only reading
 * the book pages uses the library helpers (scoped to the child's grade).
 */

export class TestError extends Error {}

async function ownChild(ctx: ParentContext, childId: string) {
  const { data } = await ctx.supabase.from("child_profiles").select("*").eq("id", childId).eq("family_id", ctx.family.id).maybeSingle();
  if (!data) throw new TestError("Child not found.");
  return data;
}

/** Subjects and chapters (with a book) the parent can build a paper from. */
export async function paperOptions(ctx: ParentContext, childId: string) {
  return listStudyChapters(await ownChild(ctx, childId));
}

export async function listTests(ctx: ParentContext, childId: string) {
  const { data } = await ctx.supabase
    .from("subjective_tests")
    .select("id, title, status, total_marks, duration_minutes, generated_at, print_ready_at, scheduled_at, created_at, subjective_submissions(status, stage, total_marks_awarded)")
    .eq("child_id", childId)
    .not("generated_at", "is", null)
    .order("created_at", { ascending: false })
    .limit(50);
  return data ?? [];
}

/** Asks the AI for a paper that fits the marks plan (one retry). */
async function writePaper(
  grade: number,
  board: string,
  subject: string,
  chapters: { number: number; title: string; pages: { page: number; text: string; topics: string[] }[] }[],
  total: number,
  minutes: number,
  materials: { title: string; text: string }[] = [],
): Promise<Paper> {
  const slots = marksPlan(total);
  const system = buildPaperPrompt({ grade, board, subject, chapters: chapters.map((c) => `Ch ${c.number}: ${c.title}`), total, minutes, slots, withMaterials: materials.length > 0 });
  // With school materials, the book gets a little less room so the request stays a sensible size.
  const book = `<chapters>\n${paperSource(chapters, materials.length ? 18_000 : 24_000)}\n</chapters>`;
  const notes = materials.length ? `\n<school_materials>\n${materials.map((m) => `<material title="${m.title.replace(/"/g, "'")}">\n${m.text}\n</material>`).join("\n")}\n</school_materials>` : "";
  const content = book + notes;
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await streamChat({ system, messages: [{ role: "user", content }], maxTokens: 16000 });
    const paper = parsePaper(result.text, slots);
    if (paper) return paper;
  }
  throw new TestError("The AI couldn't write a paper that fits the marks just now. Please try again.");
}

async function saveQuestions(ctx: ParentContext, testId: string, childId: string, questions: PaperQuestion[]) {
  const { data: saved, error } = await ctx.supabase
    .from("subjective_questions")
    .insert(
      questions.map((q) => ({
        test_id: testId,
        child_id: childId,
        position: q.position,
        section: q.section,
        question_type: q.type,
        prompt: q.prompt,
        options: q.options as Json,
        max_marks: q.marks,
        answer_lines: q.answerLines,
      })),
    )
    .select("id, position");
  if (error || !saved) throw new Error(`Could not save the questions: ${error?.message}`);
  const idOf = new Map(saved.map((s) => [s.position, s.id]));
  const { error: keyError } = await ctx.supabase.from("subjective_answer_keys").insert(
    questions.map((q) => ({ question_id: idOf.get(q.position)!, child_id: childId, model_answer: q.modelAnswer, rubric: q.rubric as unknown as Json })),
  );
  if (keyError) throw new Error(`Could not save the answers: ${keyError.message}`);
}

export interface NewTest {
  subjectId: string;
  chapterIds: string[];
  totalMarks: number;
  minutes: number;
  title?: string;
  /** Study materials the parent added (school notes, worksheets) to include. */
  materialIds?: string[];
}

/** Creates a test and writes its paper. Returns the test id. */
export async function createTestPaper(ctx: ParentContext, childId: string, input: NewTest) {
  const child = await ownChild(ctx, childId);
  const options = await listStudyChapters(child);
  const subject = options.find((s) => s.id === input.subjectId);
  if (!subject) throw new TestError("Choose one of your child's subjects.");
  const chosen = subject.chapters.filter((c) => input.chapterIds.includes(c.id));
  if (!chosen.length || chosen.length !== input.chapterIds.length) throw new TestError("Choose chapters from that subject.");

  const chapters = (await Promise.all(chosen.map((c) => getStudyChapter(child, c.id)))).filter((c): c is NonNullable<typeof c> => Boolean(c));
  if (!chapters.length) throw new TestError("Those chapters have no book pages yet.");
  const materials = await materialText(ctx, child.id, input.materialIds ?? []);
  const paper = await writePaper(child.grade_id ?? 0, child.board, subject.name, chapters, input.totalMarks, input.minutes, materials);

  const { data: test, error } = await ctx.supabase
    .from("subjective_tests")
    .insert({
      child_id: child.id,
      title: (input.title?.trim() || paper.title).slice(0, 200),
      instructions: paper.instructions.join("\n"),
      subject_id: subject.id,
      chapter_id: chosen[0].id,
      chapter_ids: chosen.map((c) => c.id),
      material_ids: (input.materialIds ?? []).slice(0, 30),
      grade_id: child.grade_id,
      total_marks: input.totalMarks,
      duration_minutes: input.minutes,
      source: "ai_generated",
      status: "draft",
      generated_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error || !test) throw new Error(`Could not save the test: ${error?.message}`);
  await saveQuestions(ctx, test.id, child.id, paper.questions);
  return test.id;
}

/** The test with its questions and model answers (parent only), plus what the PDFs need. */
export async function getTest(ctx: ParentContext, childId: string, testId: string) {
  const child = await ownChild(ctx, childId);
  const { data: test } = await ctx.supabase.from("subjective_tests").select("*").eq("id", testId).eq("child_id", child.id).maybeSingle();
  if (!test) return null;
  const { data: questions } = await ctx.supabase.from("subjective_questions").select("*").eq("test_id", test.id).order("position");
  const [{ data: keys }, { data: subject }, { data: chapters }] = await Promise.all([
    ctx.supabase.from("subjective_answer_keys").select("question_id, model_answer, rubric").in("question_id", (questions ?? []).map((q) => q.id)),
    test.subject_id ? ctx.supabase.schema("academic").from("subjects").select("name").eq("id", test.subject_id).maybeSingle() : { data: null },
    test.chapter_ids.length ? ctx.supabase.schema("academic").from("chapters").select("id, chapter_number, title").in("id", test.chapter_ids) : { data: [] },
  ]);
  const keyOf = new Map((keys ?? []).map((k) => [k.question_id, k]));
  const paperQuestions: PaperQuestion[] = (questions ?? []).map((q) => {
    const key = keyOf.get(q.id);
    return {
      position: q.position,
      section: (q.section ?? "B") as PaperQuestion["section"],
      type: q.question_type as PaperQuestion["type"],
      prompt: q.prompt,
      options: (q.options ?? []) as string[],
      marks: Number(q.max_marks),
      modelAnswer: key?.model_answer ?? "",
      rubric: (key?.rubric ?? []) as PaperQuestion["rubric"],
      answerLines: q.answer_lines,
    };
  });
  const chapterLabels = (chapters ?? []).sort((a, b) => a.chapter_number - b.chapter_number).map((c) => `Ch ${c.chapter_number}: ${c.title}`);
  const meta: PaperMeta = {
    title: test.title,
    childName: child.display_name || child.first_name,
    grade: test.grade_id ?? child.grade_id,
    subject: subject?.name ?? "",
    chapters: chapterLabels,
    totalMarks: test.total_marks ?? paperQuestions.reduce((n, q) => n + q.marks, 0),
    minutes: test.duration_minutes ?? 60,
    instructions: (test.instructions ?? "").split("\n").filter(Boolean),
  };
  const questionRefs = (questions ?? []).map((q) => ({ id: q.id, position: q.position }));
  return { test, child, questions: paperQuestions, questionRefs, meta };
}

/** Writes a fresh paper for a test that hasn't been printed yet. */
export async function regeneratePaper(ctx: ParentContext, childId: string, testId: string) {
  const current = await getTest(ctx, childId, testId);
  if (!current) throw new TestError("Test not found.");
  if (current.test.print_ready_at) throw new TestError("This paper is already printed. Create a new test instead.");
  const options = await listStudyChapters(current.child);
  const subject = options.find((s) => s.id === current.test.subject_id);
  const chapters = (await Promise.all(current.test.chapter_ids.map((id) => getStudyChapter(current.child, id)))).filter((c): c is NonNullable<typeof c> => Boolean(c));
  if (!subject || !chapters.length) throw new TestError("Those chapters have no book pages any more.");
  const materials = await materialText(ctx, current.child.id, current.test.material_ids ?? []);
  const paper = await writePaper(current.child.grade_id ?? 0, current.child.board, subject.name, chapters, current.meta.totalMarks, current.meta.minutes, materials);
  const { error } = await ctx.supabase.from("subjective_questions").delete().eq("test_id", testId);
  if (error) throw new Error(`Could not replace the questions: ${error.message}`);
  await saveQuestions(ctx, testId, current.child.id, paper.questions);
  await ctx.supabase.from("subjective_tests").update({ instructions: paper.instructions.join("\n"), generated_at: new Date().toISOString() }).eq("id", testId);
}

/** The parent has printed the paper: schedule the exam (the child sees it from now on). */
export async function scheduleExam(ctx: ParentContext, childId: string, testId: string, scheduledAt: Date, minutes: number) {
  const current = await getTest(ctx, childId, testId);
  if (!current) throw new TestError("Test not found.");
  if (Number.isNaN(scheduledAt.getTime())) throw new TestError("Choose a date and time.");
  if (scheduledAt.getTime() < Date.now() - 5 * 60_000) throw new TestError("Choose a time in the future.");
  const { data: submission } = await ctx.supabase.from("subjective_submissions").select("status, started_at").eq("test_id", testId).maybeSingle();
  if (submission && (submission.status !== "draft" || submission.started_at)) throw new TestError("This test has already been started.");
  const { error } = await ctx.supabase
    .from("subjective_tests")
    .update({ print_ready_at: current.test.print_ready_at ?? new Date().toISOString(), scheduled_at: scheduledAt.toISOString(), duration_minutes: minutes, status: "assigned" })
    .eq("id", testId);
  if (error) throw new Error(`Could not schedule the exam: ${error.message}`);
}

/** Back to draft (not printed / not scheduled). */
export async function unscheduleExam(ctx: ParentContext, childId: string, testId: string) {
  await ownChild(ctx, childId);
  const { error } = await ctx.supabase.from("subjective_tests").update({ status: "draft", scheduled_at: null, print_ready_at: null }).eq("id", testId).eq("child_id", childId);
  if (error) throw new Error(error.message);
}

export async function deleteTest(ctx: ParentContext, childId: string, testId: string) {
  await ownChild(ctx, childId);
  const { error } = await ctx.supabase.from("subjective_tests").delete().eq("id", testId).eq("child_id", childId);
  if (error) throw new Error(error.message);
}

/** The child's attempt: photos, what the AI read, marks and feedback (parent's own client, so RLS applies). */
export async function getAttempt(ctx: ParentContext, testId: string, questions: { id: string; position: number }[]) {
  const { data: s } = await ctx.supabase
    .from("subjective_submissions")
    .select("id, status, stage, started_at, time_up_at, uploaded_at, photo_paths, total_marks_awarded, overall_feedback, graded_by")
    .eq("test_id", testId)
    .maybeSingle();
  if (!s?.started_at) return null;
  const [{ data: answers }, { data: signed }] = await Promise.all([
    ctx.supabase.from("subjective_answers").select("question_id, answer_text, marks_awarded, feedback, ai_feedback").eq("submission_id", s.id),
    s.photo_paths.length ? ctx.supabase.storage.from("family-files").createSignedUrls(s.photo_paths, 3600) : Promise.resolve({ data: [] as { signedUrl: string }[] }),
  ]);
  const byQuestion = new Map((answers ?? []).map((a) => [a.question_id, a]));
  const late = Boolean(s.uploaded_at && s.time_up_at && new Date(s.uploaded_at).getTime() > new Date(s.time_up_at).getTime() + UPLOAD_MINUTES * 60_000);
  return {
    id: s.id,
    stage: s.stage,
    startedAt: s.started_at,
    uploadedAt: s.uploaded_at,
    late,
    total: s.total_marks_awarded === null ? null : Number(s.total_marks_awarded),
    overall: s.overall_feedback,
    gradedBy: s.graded_by,
    photos: (signed ?? []).map((x) => x.signedUrl).filter((url): url is string => Boolean(url)),
    answers: questions.map((q) => {
      const a = byQuestion.get(q.id);
      const checked = ((a?.ai_feedback as { checkedWords?: { read: string; child: string | null }[] } | null)?.checkedWords ?? []).filter((w) => w.child && w.child !== w.read);
      return { questionId: q.id, position: q.position, answer: a?.answer_text ?? null, marks: a?.marks_awarded === null || a?.marks_awarded === undefined ? null : Number(a.marks_awarded), feedback: a?.feedback ?? null, checked };
    }),
  };
}

/** The parent changes the marks for one answer (e.g. the AI misread it); the total follows. */
export async function adjustMarks(ctx: ParentContext, childId: string, testId: string, questionId: string, marks: number) {
  await ownChild(ctx, childId);
  const [{ data: question }, { data: submission }] = await Promise.all([
    ctx.supabase.from("subjective_questions").select("id, max_marks").eq("id", questionId).eq("test_id", testId).eq("child_id", childId).maybeSingle(),
    ctx.supabase.from("subjective_submissions").select("id, stage").eq("test_id", testId).eq("child_id", childId).maybeSingle(),
  ]);
  if (!question || !submission) throw new TestError("Answer not found.");
  if (submission.stage !== "marked") throw new TestError("The paper hasn't been marked yet.");
  const value = Math.round(marks * 2) / 2;
  if (!(value >= 0 && value <= Number(question.max_marks))) throw new TestError(`Marks must be between 0 and ${Number(question.max_marks)}.`);
  const { error } = await ctx.supabase
    .from("subjective_answers")
    .upsert({ submission_id: submission.id, question_id: question.id, child_id: childId, marks_awarded: value }, { onConflict: "submission_id,question_id" });
  if (error) throw new Error(`Could not save the marks: ${error.message}`);
  const { data: all } = await ctx.supabase.from("subjective_answers").select("marks_awarded").eq("submission_id", submission.id);
  const total = (all ?? []).reduce((n, a) => n + Number(a.marks_awarded ?? 0), 0);
  const { error: totalError } = await ctx.supabase.from("subjective_submissions").update({ total_marks_awarded: total, graded_by: "parent" }).eq("id", submission.id);
  if (totalError) throw new Error(`Could not update the total: ${totalError.message}`);
}

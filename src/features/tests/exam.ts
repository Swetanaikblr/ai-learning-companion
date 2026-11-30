import "server-only";
import { alertParents } from "@/features/kids/alerts";
import { streamChat } from "@/lib/ai/chat";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/types/database";
import type { QuestionType } from "./paper";
import {
  EARLY_START_MINUTES,
  MAX_PHOTOS,
  UPLOAD_MINUTES,
  applyClarification,
  buildMarkingPrompt,
  buildReadingPrompt,
  finalAnswer,
  isBlank,
  markingTurn,
  parseMarks,
  parseReading,
  pendingQuestions,
  type ExamQuestion,
  type MarkResult,
  type ReadAnswer,
} from "./marking";

/*
 * Testing buddy, child side. Kids mode has no Supabase user session, so this
 * uses the admin client with every query scoped to the verified child. Model
 * answers never leave the server; the child sees marks and feedback only.
 */

type ChildRow = Database["public"]["Tables"]["child_profiles"]["Row"];
type Submission = Database["public"]["Tables"]["subjective_submissions"]["Row"];

export class ExamError extends Error {}

const BUCKET = "family-files";
const SUBMISSION_FIELDS = "id, status, stage, started_at, time_up_at, uploaded_at, photo_paths, reading, total_marks_awarded, overall_feedback";

async function loadTest(child: ChildRow, testId: string) {
  const { data } = await createAdminClient()
    .from("subjective_tests")
    .select("id, title, status, scheduled_at, duration_minutes, total_marks, subject_id, grade_id")
    .eq("id", testId)
    .eq("child_id", child.id)
    .eq("status", "assigned")
    .not("scheduled_at", "is", null)
    .maybeSingle();
  if (!data) throw new ExamError("This test isn't ready for you.");
  return data;
}

async function loadSubmission(testId: string, childId: string) {
  const { data } = await createAdminClient().from("subjective_submissions").select(SUBMISSION_FIELDS).eq("test_id", testId).eq("child_id", childId).maybeSingle();
  return data as Pick<Submission, "id" | "status" | "stage" | "started_at" | "time_up_at" | "uploaded_at" | "photo_paths" | "reading" | "total_marks_awarded" | "overall_feedback"> | null;
}

async function loadQuestions(testId: string, childId: string): Promise<(ExamQuestion & { id: string })[]> {
  const { data } = await createAdminClient().from("subjective_questions").select("id, position, question_type, prompt, options, max_marks").eq("test_id", testId).eq("child_id", childId).order("position");
  return (data ?? []).map((q) => ({ id: q.id, position: q.position, type: q.question_type as QuestionType, prompt: q.prompt, options: (q.options ?? []) as string[], marks: Number(q.max_marks) }));
}

/** Tests the child can see: upcoming and recent, with how far they got. */
export async function listChildExams(child: ChildRow) {
  const { data } = await createAdminClient()
    .from("subjective_tests")
    .select("id, title, scheduled_at, duration_minutes, total_marks, subjective_submissions(stage, total_marks_awarded)")
    .eq("child_id", child.id)
    .eq("status", "assigned")
    .not("scheduled_at", "is", null)
    .order("scheduled_at", { ascending: false })
    .limit(30);
  return (data ?? []).map((t) => {
    const s = Array.isArray(t.subjective_submissions) ? t.subjective_submissions[0] : t.subjective_submissions;
    return {
      id: t.id,
      title: t.title,
      scheduledAt: t.scheduled_at!,
      minutes: t.duration_minutes ?? 60,
      totalMarks: t.total_marks ?? 0,
      stage: (s?.stage ?? null) as string | null,
      score: s?.stage === "marked" && s.total_marks_awarded !== null ? Number(s.total_marks_awarded) : null,
    };
  });
}

/** The exam to ring the alarm for: scheduled in the next day (or up to 3 hours ago) and not started. */
export async function nextExam(child: ChildRow) {
  const now = Date.now();
  const exams = await listChildExams(child);
  return (
    exams
      .filter((e) => !e.stage || e.stage === "writing")
      .filter((e) => {
        const at = new Date(e.scheduledAt).getTime();
        return at > now - 3 * 3600_000 && at < now + 24 * 3600_000;
      })
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
      .map((e) => ({ id: e.id, title: e.title, scheduledAt: e.scheduledAt, minutes: e.minutes }))[0] ?? null
  );
}

export interface ExamView {
  id: string;
  title: string;
  scheduledAt: string;
  minutes: number;
  totalMarks: number;
  /** Server time, so the browser can correct its clock. */
  now: string;
  canStartAt: string;
  stage: "not_started" | "writing" | "uploading" | "reading" | "checking" | "marking" | "marked";
  startedAt: string | null;
  timeUpAt: string | null;
  uploadBy: string | null;
  late: boolean;
  photos: { path: string; url: string }[];
  /** Words to check with the child (checking stage). */
  questions: { id: string; position: number; word: string; options: string[]; context: string; chosen: string | null }[];
  result: { score: number; overall: string; answers: { position: number; prompt: string; marks: number; max: number; answer: string; feedback: string }[] } | null;
}

/** Everything the exam screen needs (no model answers). */
export async function getExam(child: ChildRow, testId: string): Promise<ExamView> {
  const test = await loadTest(child, testId);
  const submission = await loadSubmission(test.id, child.id);
  const admin = createAdminClient();
  const paths = submission?.photo_paths ?? [];
  const { data: signed } = paths.length ? await admin.storage.from(BUCKET).createSignedUrls(paths, 3600) : { data: [] };
  const reading = (submission?.reading ?? []) as unknown as ReadAnswer[];

  let result: ExamView["result"] = null;
  if (submission?.stage === "marked") {
    const [questions, { data: answers }] = await Promise.all([
      loadQuestions(test.id, child.id),
      admin.from("subjective_answers").select("question_id, answer_text, marks_awarded, feedback").eq("submission_id", submission.id),
    ]);
    const byQuestion = new Map((answers ?? []).map((a) => [a.question_id, a]));
    result = {
      score: Number(submission.total_marks_awarded ?? 0),
      overall: submission.overall_feedback ?? "",
      answers: questions.map((q) => {
        const a = byQuestion.get(q.id);
        return { position: q.position, prompt: q.prompt, marks: Number(a?.marks_awarded ?? 0), max: q.marks, answer: a?.answer_text ?? "", feedback: a?.feedback ?? "" };
      }),
    };
  }

  const timeUp = submission?.time_up_at ?? null;
  return {
    id: test.id,
    title: test.title,
    scheduledAt: test.scheduled_at!,
    minutes: test.duration_minutes ?? 60,
    totalMarks: test.total_marks ?? 0,
    now: new Date().toISOString(),
    canStartAt: new Date(new Date(test.scheduled_at!).getTime() - EARLY_START_MINUTES * 60_000).toISOString(),
    stage: (submission?.started_at ? submission.stage : "not_started") as ExamView["stage"],
    startedAt: submission?.started_at ?? null,
    timeUpAt: timeUp,
    uploadBy: timeUp ? new Date(new Date(timeUp).getTime() + UPLOAD_MINUTES * 60_000).toISOString() : null,
    late: Boolean(timeUp && submission?.uploaded_at && new Date(submission.uploaded_at).getTime() > new Date(timeUp).getTime() + UPLOAD_MINUTES * 60_000),
    photos: paths.map((path, i) => ({ path, url: signed?.[i]?.signedUrl ?? "" })),
    questions: reading.flatMap((a) => a.unclear.map((u) => ({ id: u.id, position: a.position, word: u.word, options: u.options, context: u.context, chosen: u.chosen }))),
    result,
  };
}

/** The parent handed over the paper: start the timer (once). */
export async function startExam(child: ChildRow, testId: string) {
  const test = await loadTest(child, testId);
  if (Date.now() < new Date(test.scheduled_at!).getTime() - EARLY_START_MINUTES * 60_000) throw new ExamError("It's not time for this test yet.");
  const existing = await loadSubmission(test.id, child.id);
  if (existing?.started_at) return;
  const now = new Date();
  const timeUp = new Date(now.getTime() + (test.duration_minutes ?? 60) * 60_000);
  const admin = createAdminClient();
  const row = { started_at: now.toISOString(), time_up_at: timeUp.toISOString(), stage: "writing", status: "draft" };
  const { error } = existing
    ? await admin.from("subjective_submissions").update(row).eq("id", existing.id).is("started_at", null)
    : await admin.from("subjective_submissions").insert({ test_id: test.id, child_id: child.id, ...row });
  // A second tap racing the first hits the unique test_id: that's fine.
  if (error && error.code !== "23505") throw new Error(`Could not start the test: ${error.message}`);
}

/** Time is up (or the child finished early): on to the photos. */
export async function finishWriting(child: ChildRow, testId: string) {
  const test = await loadTest(child, testId);
  const s = await loadSubmission(test.id, child.id);
  if (!s?.started_at) throw new ExamError("Start the test first.");
  if (s.stage !== "writing") return;
  const now = new Date();
  const timeUp = s.time_up_at && new Date(s.time_up_at) < now ? s.time_up_at : now.toISOString();
  await createAdminClient().from("subjective_submissions").update({ stage: "uploading", time_up_at: timeUp }).eq("id", s.id).eq("stage", "writing");
}

const MIME_EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
export type PhotoMime = keyof typeof MIME_EXT;

/** Checks the file really is the image type it claims (magic bytes). */
export function sniffImage(bytes: Uint8Array): PhotoMime | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

/** Saves one photo of the answer sheets. */
export async function addPhoto(child: ChildRow, testId: string, bytes: Uint8Array) {
  const mime = sniffImage(bytes);
  if (!mime) throw new ExamError("That doesn't look like a photo. Try again.");
  const test = await loadTest(child, testId);
  const s = await loadSubmission(test.id, child.id);
  if (!s?.started_at) throw new ExamError("Start the test first.");
  if (s.stage === "writing") await finishWriting(child, testId);
  else if (s.stage !== "uploading") throw new ExamError("Your paper is already sent.");
  if (s.photo_paths.length >= MAX_PHOTOS) throw new ExamError(`That's the most photos (${MAX_PHOTOS}).`);

  const admin = createAdminClient();
  const path = `${child.family_id}/${child.id}/tests/${test.id}/${crypto.randomUUID()}.${MIME_EXT[mime]}`;
  const { error } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
  if (error) throw new Error(`Could not save the photo: ${error.message}`);
  const { error: saveError } = await admin.from("subjective_submissions").update({ photo_paths: [...s.photo_paths, path] }).eq("id", s.id);
  if (saveError) {
    await admin.storage.from(BUCKET).remove([path]);
    throw new Error(`Could not save the photo: ${saveError.message}`);
  }
}

export async function removePhoto(child: ChildRow, testId: string, path: string) {
  const test = await loadTest(child, testId);
  const s = await loadSubmission(test.id, child.id);
  if (!s || s.stage !== "uploading" || !s.photo_paths.includes(path)) throw new ExamError("That photo can't be removed now.");
  const admin = createAdminClient();
  await admin.from("subjective_submissions").update({ photo_paths: s.photo_paths.filter((p) => p !== path) }).eq("id", s.id);
  await admin.storage.from(BUCKET).remove([path]);
}

/** Sends the photos: the AI reads the handwriting. Returns the next stage. */
export async function submitPhotos(child: ChildRow, testId: string) {
  const test = await loadTest(child, testId);
  const s = await loadSubmission(test.id, child.id);
  if (!s?.started_at) throw new ExamError("Start the test first.");
  if (s.stage === "uploading") {
    if (!s.photo_paths.length) throw new ExamError("Take a photo of your answer sheets first.");
    // Only one request moves the paper on, even if the button is tapped twice.
    const { data: moved } = await createAdminClient()
      .from("subjective_submissions")
      .update({ stage: "reading", status: "submitted", uploaded_at: new Date().toISOString() })
      .eq("id", s.id)
      .eq("stage", "uploading")
      .select("id");
    if (!moved?.length) return (await loadSubmission(test.id, child.id))?.stage ?? "reading";
  } else if (s.stage !== "reading") {
    return s.stage;
  }
  return readPaper(child, test.id, test.grade_id);
}

async function readPaper(child: ChildRow, testId: string, grade: number | null) {
  const admin = createAdminClient();
  const s = (await loadSubmission(testId, child.id))!;
  const questions = await loadQuestions(testId, child.id);
  const images = await Promise.all(
    s.photo_paths.map(async (path) => {
      const { data, error } = await admin.storage.from(BUCKET).download(path);
      if (error || !data) throw new Error(`Could not open a photo: ${error?.message}`);
      const bytes = new Uint8Array(await data.arrayBuffer());
      return { mimeType: sniffImage(bytes) ?? "image/jpeg", data: Buffer.from(bytes).toString("base64") };
    }),
  );

  let reading: ReadAnswer[] | null = null;
  for (let attempt = 0; attempt < 2 && !reading; attempt++) {
    const result = await streamChat({
      system: buildReadingPrompt(questions, grade ?? child.grade_id),
      messages: [{ role: "user", content: `Here are ${images.length} photo${images.length === 1 ? "" : "s"} of the answer sheets, in page order. Read the student's answers.` }],
      images,
      maxTokens: 8000,
      temperature: 0.1,
    });
    // Photos that aren't suitable for a child: don't read them, and tell the parents.
    if (/^\s*UNSAFE\b/i.test(result.text) || result.stopReason === "refusal") {
      await alertParents(child, { title: "Exam photos need a look", body: "The photos sent for a test didn't look like answer sheets suitable for a child, so they weren't marked. Please check them on the test page.", high: true, data: { kind: "exam_photos", test_id: testId } });
      throw new ExamError("These photos can't be used. Please ask a grown-up to help you send photos of your answer pages.");
    }
    reading = parseReading(result.text, questions);
  }
  if (!reading) throw new ExamError("I couldn't read your paper just now. Let's try again!");

  const next = pendingQuestions(reading).length ? "checking" : "marking";
  await admin.from("subjective_submissions").update({ reading: reading as unknown as Json, stage: next, status: "under_review" }).eq("id", s.id);
  return next;
}

/** The child's answer to "is it cat or eat?". Returns how many words are left to check. */
export async function clarifyWord(child: ChildRow, testId: string, id: string, chosen: string) {
  const test = await loadTest(child, testId);
  const s = await loadSubmission(test.id, child.id);
  if (!s || s.stage !== "checking") throw new ExamError("There's nothing to check right now.");
  const next = applyClarification(s.reading as unknown as ReadAnswer[], id, chosen);
  if (!next) throw new ExamError("Please choose one of the answers.");
  const left = pendingQuestions(next).length;
  await createAdminClient()
    .from("subjective_submissions")
    .update({ reading: next as unknown as Json, ...(left ? {} : { stage: "marking" }) })
    .eq("id", s.id)
    .eq("stage", "checking");
  return left;
}

/** Marks the paper against the model answers and rubric. */
export async function markExam(child: ChildRow, testId: string) {
  const test = await loadTest(child, testId);
  const s = await loadSubmission(test.id, child.id);
  if (!s || s.stage === "marked") return;
  if (s.stage !== "marking") throw new ExamError("Your paper isn't ready to mark yet.");
  const admin = createAdminClient();
  const questions = await loadQuestions(test.id, child.id);
  const [{ data: keys }, { data: subject }] = await Promise.all([
    admin.from("subjective_answer_keys").select("question_id, model_answer, rubric").in("question_id", questions.map((q) => q.id)),
    test.subject_id ? admin.schema("academic").from("subjects").select("name").eq("id", test.subject_id).maybeSingle() : { data: null },
  ]);
  const keyOf = new Map((keys ?? []).map((k) => [k.question_id, k]));
  const reading = new Map(((s.reading ?? []) as unknown as ReadAnswer[]).map((a) => [a.position, a]));
  const items = questions.map((q) => {
    const read = reading.get(q.position);
    const key = keyOf.get(q.id);
    return { ...q, answer: read ? finalAnswer(read) : "", modelAnswer: key?.model_answer ?? "", rubric: (key?.rubric ?? []) as { point: string; marks: number }[] };
  });

  // Blank answers score 0 without asking the AI.
  const toMark = items.filter((q) => !isBlank(q.answer));
  let marked: { results: MarkResult[]; overall: string } | null = toMark.length ? null : { results: [], overall: "It looks like the answers were left empty. Let's practise these chapters together and try again!" };
  for (let attempt = 0; attempt < 2 && !marked; attempt++) {
    const result = await streamChat({
      system: buildMarkingPrompt({ grade: test.grade_id ?? child.grade_id, subject: subject?.name ?? "school", childName: child.display_name || child.first_name }),
      messages: [{ role: "user", content: markingTurn(toMark) }],
      maxTokens: 8000,
      temperature: 0.2,
    });
    marked = parseMarks(result.text, toMark);
  }
  if (!marked) throw new ExamError("I couldn't mark your paper just now. Let's try again!");

  const resultOf = new Map(marked.results.map((r) => [r.position, r]));
  const rows = items.map((q) => {
    const r = resultOf.get(q.position);
    const read = reading.get(q.position);
    return {
      submission_id: s.id,
      question_id: q.id,
      child_id: child.id,
      answer_text: q.answer.slice(0, 6000),
      marks_awarded: r?.marks ?? 0,
      feedback: r?.feedback || (isBlank(q.answer) ? "No answer was written for this one." : null),
      ai_feedback: { readByAi: true, checkedWords: (read?.unclear ?? []).map((u) => ({ read: u.word, child: u.chosen })) } as Json,
    };
  });
  const { error } = await admin.from("subjective_answers").upsert(rows, { onConflict: "submission_id,question_id" });
  if (error) throw new Error(`Could not save the marks: ${error.message}`);
  const total = rows.reduce((n, r) => n + Number(r.marks_awarded), 0);
  await admin
    .from("subjective_submissions")
    .update({ stage: "marked", status: "graded", total_marks_awarded: total, overall_feedback: marked.overall || null, graded_by: "ai" })
    .eq("id", s.id);
}

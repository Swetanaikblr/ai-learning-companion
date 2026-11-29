import "server-only";
import { getStudyChapter } from "@/features/study/server";
import { getTutorChild } from "@/features/tutor/service";
import { streamChat } from "@/lib/ai/chat";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/types/database";
import { buildQuizPrompt, buildShortAnswerJudgePrompt, parseQuiz, quizPagesTurn, quizSource, shortAnswerMatches } from "./generate";

/*
 * Kids-mode quizzes. Kids mode has no Supabase user session, so this uses the
 * admin client with every query scoped to the verified child. Answer keys never
 * leave the server until a question has been answered.
 */

type ChildRow = Database["public"]["Tables"]["child_profiles"]["Row"];

export class QuizError extends Error {}

/** Chapters the child studied recently (newest first), with the pages they covered. */
export async function recentlyStudied(child: ChildRow, limit = 6) {
  const { data } = await createAdminClient()
    .from("app_usage")
    .select("detail, last_seen_at")
    .eq("child_id", child.id)
    .eq("module", "study")
    .not("detail->>chapterId", "is", null)
    .order("last_seen_at", { ascending: false })
    .limit(200);
  const byChapter = new Map<string, { chapterId: string; chapter: string; subject: string; pages: Set<number>; lastSeen: string }>();
  for (const row of data ?? []) {
    const d = (row.detail ?? {}) as { chapterId?: string; chapter?: string; subject?: string; pages?: number[] };
    if (!d.chapterId) continue;
    const entry = byChapter.get(d.chapterId) ?? { chapterId: d.chapterId, chapter: d.chapter ?? "Chapter", subject: d.subject ?? "", pages: new Set<number>(), lastSeen: row.last_seen_at };
    for (const p of d.pages ?? []) entry.pages.add(p);
    byChapter.set(d.chapterId, entry);
  }
  return [...byChapter.values()].slice(0, limit).map((c) => ({ ...c, pages: [...c.pages].sort((a, b) => a - b) }));
}

/** Writes a new quiz on a chapter of the child's class (focused on pages they studied). Returns its id. */
export async function createChapterQuiz(child: ChildRow, chapterId: string, count: number) {
  const chapter = await getStudyChapter(child, chapterId);
  if (!chapter) throw new QuizError("That chapter isn't in your books.");
  const studied = (await recentlyStudied(child, 50)).find((c) => c.chapterId === chapterId)?.pages ?? [];
  const source = quizSource(chapter.pages, studied);
  const profile = await getTutorChild(child);

  let questions = parseQuiz("", count);
  for (let attempt = 0; attempt < 2 && questions.length < Math.min(count, 4); attempt++) {
    const result = await streamChat({
      system: buildQuizPrompt(profile, count),
      messages: [{ role: "user", content: quizPagesTurn(source) }],
      maxTokens: 6000,
    });
    questions = parseQuiz(result.text, count);
  }
  if (questions.length < Math.min(count, 4)) throw new QuizError("I couldn't make a good quiz just now. Please try again!");

  const admin = createAdminClient();
  const { data: subject } = await admin.schema("academic").from("chapters").select("subject_id").eq("id", chapterId).maybeSingle();
  const { data: quiz, error } = await admin
    .from("quizzes")
    .insert({
      child_id: child.id,
      title: `Ch ${chapter.number}: ${chapter.title}`.slice(0, 200),
      description: studied.length ? `Pages ${studied.join(", ")}` : "Whole chapter",
      subject_id: subject?.subject_id ?? null,
      chapter_id: chapterId,
      source: "ai_generated",
      status: "published",
    })
    .select("id")
    .single();
  if (error || !quiz) throw new Error(`Could not save the quiz: ${error?.message}`);

  const rows = questions.map((q, i) => ({
    quiz_id: quiz.id,
    child_id: child.id,
    position: i + 1,
    question_type: q.type,
    prompt: q.prompt,
    options: (q.type === "single_choice" ? q.options : q.type === "true_false" ? ["True", "False"] : []) as Json,
    hint: q.page ? `Page ${q.page}` : null,
    points: 1,
  }));
  const { data: saved, error: qError } = await admin.from("quiz_questions").insert(rows).select("id, position");
  if (qError || !saved) throw new Error(`Could not save the questions: ${qError?.message}`);
  const idByPosition = new Map(saved.map((s) => [s.position, s.id]));
  const { error: kError } = await admin.from("quiz_answer_keys").insert(
    questions.map((q, i) => ({
      question_id: idByPosition.get(i + 1)!,
      child_id: child.id,
      // Responses are compared as JSON: an option index, true/false, or text.
      correct_answer: q.answer as Json,
      explanation: q.explanation,
    })),
  );
  if (kError) throw new Error(`Could not save the answers: ${kError.message}`);
  return quiz.id;
}

export interface QuizView {
  id: string;
  title: string;
  description: string | null;
  attemptId: string;
  status: string;
  questions: {
    id: string;
    position: number;
    type: "single_choice" | "true_false" | "short_answer";
    prompt: string;
    options: string[];
    page: string | null;
    answered: null | { response: unknown; correct: boolean | null; correctAnswer: string; explanation: string | null };
  }[];
  score: number | null;
  maxScore: number | null;
}

/** The quiz for taking: questions without answers (answers only for questions already answered). Starts an attempt if needed. */
export async function getQuizForChild(child: ChildRow, quizId: string): Promise<QuizView | null> {
  const admin = createAdminClient();
  const { data: quiz } = await admin.from("quizzes").select("id, title, description").eq("id", quizId).eq("child_id", child.id).eq("status", "published").maybeSingle();
  if (!quiz) return null;

  let { data: attempt } = await admin
    .from("quiz_attempts")
    .select("id, status, score, max_score")
    .eq("quiz_id", quiz.id)
    .eq("child_id", child.id)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!attempt) {
    const { data } = await admin.from("quiz_attempts").insert({ quiz_id: quiz.id, child_id: child.id }).select("id, status, score, max_score").single();
    attempt = data;
  }
  if (!attempt) return null;

  const [{ data: questions }, { data: answers }] = await Promise.all([
    admin.from("quiz_questions").select("id, position, question_type, prompt, options, hint").eq("quiz_id", quiz.id).order("position"),
    admin.from("quiz_attempt_answers").select("question_id, response, is_correct").eq("attempt_id", attempt.id),
  ]);
  const answeredIds = (answers ?? []).map((a) => a.question_id);
  const { data: keys } = answeredIds.length
    ? await admin.from("quiz_answer_keys").select("question_id, correct_answer, explanation").in("question_id", answeredIds)
    : { data: [] as { question_id: string; correct_answer: Json; explanation: string | null }[] };

  return {
    id: quiz.id,
    title: quiz.title,
    description: quiz.description,
    attemptId: attempt.id,
    status: attempt.status,
    score: attempt.score,
    maxScore: attempt.max_score,
    questions: (questions ?? []).map((q) => {
      const answer = answers?.find((a) => a.question_id === q.id);
      const key = keys?.find((k) => k.question_id === q.id);
      const options = (q.options ?? []) as string[];
      return {
        id: q.id,
        position: q.position,
        type: q.question_type as QuizView["questions"][number]["type"],
        prompt: q.prompt,
        options,
        page: q.hint,
        answered: answer && key ? { response: answer.response, correct: answer.is_correct, correctAnswer: answerText(q.question_type, key.correct_answer, options), explanation: key.explanation } : null,
      };
    }),
  };
}

function answerText(type: string, correct: Json, options: string[]) {
  if (type === "single_choice" && typeof correct === "number") return options[correct] ?? "";
  if (type === "true_false") return correct === true ? "True" : "False";
  return String(correct ?? "");
}

/** Marks one answer. Answers can't be changed once given. */
export async function answerQuestion(child: ChildRow, attemptId: string, questionId: string, response: number | boolean | string) {
  const admin = createAdminClient();
  const { data: attempt } = await admin.from("quiz_attempts").select("id, quiz_id, status").eq("id", attemptId).eq("child_id", child.id).maybeSingle();
  if (!attempt || attempt.status !== "in_progress") throw new QuizError("This quiz is already finished.");
  const { data: question } = await admin.from("quiz_questions").select("id, question_type, options, prompt").eq("id", questionId).eq("quiz_id", attempt.quiz_id).maybeSingle();
  if (!question) throw new QuizError("That question isn't in this quiz.");
  const { data: existing } = await admin.from("quiz_attempt_answers").select("id").eq("attempt_id", attempt.id).eq("question_id", question.id).maybeSingle();
  if (existing) throw new QuizError("You've already answered this one.");
  const { data: key } = await admin.from("quiz_answer_keys").select("correct_answer, explanation").eq("question_id", question.id).single();
  if (!key) throw new QuizError("This question can't be marked.");

  const typeOk =
    (question.question_type === "single_choice" && typeof response === "number") ||
    (question.question_type === "true_false" && typeof response === "boolean") ||
    (question.question_type === "short_answer" && typeof response === "string" && response.trim().length > 0 && response.length <= 300);
  if (!typeOk) throw new QuizError("Please pick or type an answer.");

  // Choices and true/false are marked by the database; short answers here (leniently).
  let preset: { is_correct: boolean; points_awarded: number } | null = null;
  if (question.question_type === "short_answer") {
    const expected = String(key.correct_answer ?? "");
    let correct = shortAnswerMatches(String(response), expected);
    if (!correct) {
      try {
        const judged = await streamChat({
          system: buildShortAnswerJudgePrompt(),
          messages: [{ role: "user", content: `Question: ${question.prompt}\nExpected answer: ${expected}\nChild's answer: ${String(response)}` }],
          maxTokens: 300,
        });
        correct = /"correct"\s*:\s*true/i.test(judged.text);
      } catch {
        correct = false;
      }
    }
    preset = { is_correct: correct, points_awarded: correct ? 1 : 0 };
  }

  const { data: saved, error } = await admin
    .from("quiz_attempt_answers")
    .insert({ attempt_id: attempt.id, question_id: question.id, child_id: child.id, response: response as Json, ...(preset ?? {}) })
    .select("is_correct")
    .single();
  if (error || !saved) throw new Error(`Could not save the answer: ${error?.message}`);
  return {
    correct: saved.is_correct === true,
    correctAnswer: answerText(question.question_type, key.correct_answer, (question.options ?? []) as string[]),
    explanation: key.explanation,
  };
}

/** Finishes the attempt; the database adds up the score. */
export async function finishQuiz(child: ChildRow, attemptId: string) {
  const { data, error } = await createAdminClient()
    .from("quiz_attempts")
    .update({ status: "submitted" })
    .eq("id", attemptId)
    .eq("child_id", child.id)
    .select("score, max_score, percentage")
    .single();
  if (error || !data) throw new QuizError("Couldn't finish the quiz.");
  return { score: Number(data.score ?? 0), max: Number(data.max_score ?? 0), percentage: Number(data.percentage ?? 0) };
}

/** The child's latest finished quizzes. */
export async function recentQuizResults(child: ChildRow, limit = 8) {
  const { data } = await createAdminClient()
    .from("quiz_attempts")
    .select("id, quiz_id, percentage, score, max_score, submitted_at, quizzes(title)")
    .eq("child_id", child.id)
    .not("submitted_at", "is", null)
    .order("submitted_at", { ascending: false })
    .limit(limit);
  return (data ?? []).map((a) => ({ id: a.id, quizId: a.quiz_id, title: (a.quizzes as { title: string } | null)?.title ?? "Quiz", percentage: Number(a.percentage ?? 0), score: Number(a.score ?? 0), max: Number(a.max_score ?? 0), at: a.submitted_at! }));
}

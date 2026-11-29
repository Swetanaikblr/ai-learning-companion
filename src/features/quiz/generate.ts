// Writing a chapter quiz with the AI, and checking what it returns (pure, testable).
import { z } from "zod";
import type { TutorChild } from "@/features/tutor/prompt";
import type { StudyPage } from "@/features/study/pages";

export const QUIZ_SIZES = [5, 10] as const;
/** Book text sent to the AI for one quiz (keeps requests quick and focused). */
const MAX_SOURCE_CHARS = 14_000;

const choice = z.object({
  type: z.literal("single_choice"),
  prompt: z.string().trim().min(5).max(400),
  options: z.array(z.string().trim().min(1).max(160)).length(4),
  answer: z.number().int().min(0).max(3),
  explanation: z.string().trim().min(3).max(400),
  page: z.number().int().nullable().optional(),
});
const trueFalse = z.object({
  type: z.literal("true_false"),
  prompt: z.string().trim().min(5).max(400),
  answer: z.boolean(),
  explanation: z.string().trim().min(3).max(400),
  page: z.number().int().nullable().optional(),
});
const short = z.object({
  type: z.literal("short_answer"),
  prompt: z.string().trim().min(5).max(400),
  answer: z.string().trim().min(1).max(200),
  explanation: z.string().trim().min(3).max(400),
  page: z.number().int().nullable().optional(),
});
export const quizQuestionSchema = z.discriminatedUnion("type", [choice, trueFalse, short]);
export type QuizQuestionDraft = z.infer<typeof quizQuestionSchema>;

/** The pages the quiz is written from: the ones the child studied (if any), within a size limit. */
export function quizSource(pages: StudyPage[], studiedPages: number[] = []) {
  const studied = new Set(studiedPages);
  const chosen = studied.size ? pages.filter((p) => studied.has(p.page)) : pages;
  const pool = chosen.length >= 2 ? chosen : pages;
  const out: StudyPage[] = [];
  let size = 0;
  // Spread across the chapter: take every n-th page if everything doesn't fit.
  const total = pool.reduce((n, p) => n + p.text.length, 0);
  const step = total > MAX_SOURCE_CHARS ? Math.ceil(total / MAX_SOURCE_CHARS) : 1;
  pool.forEach((p, i) => {
    if (i % step === 0 && size + p.text.length <= MAX_SOURCE_CHARS) {
      out.push(p);
      size += p.text.length;
    }
  });
  return out.length ? out : pool.slice(0, 1);
}

export function buildQuizPrompt(child: TutorChild, count: number) {
  const short = count >= 10 ? 2 : 1;
  const tf = count >= 10 ? 2 : 1;
  const mcq = count - short - tf;
  return [
    `You write a practice quiz for ${child.name}, a Class ${child.grade} ${child.board} student in India, from pages of their own textbook given in <pages>.`,
    "",
    `Write exactly ${count} questions: ${mcq} multiple-choice ("single_choice", 4 options, exactly one correct), ${tf} true/false, and ${short} short-answer (answer is one word or a short phrase).`,
    "- Every question must be answerable from the given pages only. Test understanding of key ideas and terms, not trivia like figure numbers or page numbers.",
    "- Mix easy and medium questions; use simple, clear language for their class. No trick questions, no \"all of the above\".",
    "- Wrong options must be plausible but clearly wrong to someone who read the pages. Put the correct option in a varied position.",
    "- For each question give a one-sentence child-friendly explanation of the right answer, and the page number (from <page n=...>) it comes from.",
    "",
    'Reply with only JSON: {"questions": [ {"type": "single_choice", "prompt": string, "options": [string, string, string, string], "answer": index 0-3, "explanation": string, "page": number}, {"type": "true_false", "prompt": string, "answer": true | false, "explanation": string, "page": number}, {"type": "short_answer", "prompt": string, "answer": string, "explanation": string, "page": number} ]}',
  ].join("\n");
}

export function quizPagesTurn(pages: StudyPage[]) {
  return `<pages>\n${pages.map((p) => `<page n="${p.page}">\n${p.text.trim()}\n</page>`).join("\n")}\n</pages>`;
}

/** Valid questions from the model's reply (bad ones are dropped, duplicates removed). */
export function parseQuiz(raw: string, max: number): QuizQuestionDraft[] {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return [];
  let data: unknown;
  try {
    data = JSON.parse(match[0]);
  } catch {
    return [];
  }
  const list = (data as { questions?: unknown[] })?.questions;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: QuizQuestionDraft[] = [];
  for (const item of list) {
    const q = quizQuestionSchema.safeParse(item);
    if (!q.success) continue;
    const key = q.data.prompt.toLowerCase().replace(/\W+/g, " ").trim();
    if (seen.has(key)) continue;
    if (q.data.type === "single_choice" && new Set(q.data.options.map((o) => o.toLowerCase())).size !== 4) continue;
    seen.add(key);
    out.push(q.data);
    if (out.length >= max) break;
  }
  return out;
}

/** Lenient check for short answers before asking the AI: same words, ignoring case, punctuation and plurals. */
export function shortAnswerMatches(response: string, answer: string) {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w && !["a", "an", "the", "is", "are", "it"].includes(w))
      .map((w) => w.replace(/(es|s)$/, ""))
      .join(" ");
  const r = norm(response);
  const a = norm(answer);
  return Boolean(r) && (r === a || (a.length > 3 && r.includes(a)));
}

/** Instructions for judging a short answer that didn't match exactly. */
export function buildShortAnswerJudgePrompt() {
  return [
    "You check a child's short quiz answer. Spelling mistakes, synonyms and different wording are fine if the meaning matches the expected answer.",
    'Reply with only JSON: {"correct": true | false}',
  ].join("\n");
}

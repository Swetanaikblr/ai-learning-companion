"use server";

import { z } from "zod";
import { getKidSession } from "@/features/kids/session";
import { isTutorConfigured } from "@/features/tutor/service";
import { QUIZ_SIZES } from "./generate";
import { QuizError, answerQuestion, createChapterQuiz, finishQuiz } from "./server";

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

async function child() {
  const session = await getKidSession();
  if (!session) throw new QuizError("Please pick your profile again.");
  return session.child;
}

function failure(error: unknown): { ok: false; error: string } {
  if (error instanceof QuizError) return { ok: false, error: error.message };
  console.error("[quiz]", error instanceof Error ? error.message : error);
  return { ok: false, error: "Oops, something went wrong. Please try again!" };
}

export async function startChapterQuiz(chapterId: string, count: number): Promise<Result<{ quizId: string }>> {
  try {
    if (!z.uuid().safeParse(chapterId).success || !(QUIZ_SIZES as readonly number[]).includes(count)) throw new QuizError("Pick a chapter and quiz size.");
    if (!isTutorConfigured()) throw new QuizError("Quizzes need the AI to be switched on. Ask a grown-up!");
    return { ok: true, quizId: await createChapterQuiz(await child(), chapterId, count) };
  } catch (error) {
    return failure(error);
  }
}

export async function submitAnswer(attemptId: string, questionId: string, response: number | boolean | string): Promise<Result<{ correct: boolean; correctAnswer: string; explanation: string | null }>> {
  try {
    if (!z.uuid().safeParse(attemptId).success || !z.uuid().safeParse(questionId).success) throw new QuizError("That question isn't in this quiz.");
    return { ok: true, ...(await answerQuestion(await child(), attemptId, questionId, response)) };
  } catch (error) {
    return failure(error);
  }
}

export async function completeQuiz(attemptId: string): Promise<Result<{ score: number; max: number; percentage: number }>> {
  try {
    if (!z.uuid().safeParse(attemptId).success) throw new QuizError("Couldn't finish the quiz.");
    return { ok: true, ...(await finishQuiz(await child(), attemptId)) };
  } catch (error) {
    return failure(error);
  }
}

import { z } from "zod";
import { getKidSession } from "@/features/kids/session";
import { ExamError, clarifyWord, finishWriting, getExam, markExam, startExam, submitPhotos } from "@/features/tests/exam";
import { TUTOR_MESSAGES } from "@/features/tutor/prompt";
import { isTutorConfigured } from "@/features/tutor/service";

// Reading handwriting and marking can take up to a minute or so.
export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("finish") }),
  z.object({ action: z.literal("submit") }),
  z.object({ action: z.literal("clarify"), id: z.string().regex(/^\d{1,3}-\d{1,2}$/), chosen: z.string().trim().min(1).max(60) }),
  z.object({ action: z.literal("mark") }),
]);

const fail = (message: string, status: number) => Response.json({ error: message }, { status });

async function child(params: Promise<{ testId: string }>) {
  const [{ testId }, session] = await Promise.all([params, getKidSession()]);
  return { testId, child: session?.child ?? null };
}

/** The exam screen's state (no model answers). */
export async function GET(_request: Request, { params }: { params: Promise<{ testId: string }> }) {
  const { testId, child: kid } = await child(params);
  if (!kid) return fail("Please pick your profile again.", 401);
  if (!UUID.test(testId)) return fail("Not found.", 404);
  try {
    return Response.json(await getExam(kid, testId), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ExamError) return fail(error.message, 404);
    throw error;
  }
}

/**
 * Exam steps for Kids mode: start the timer, finish writing, send the photos
 * (the AI reads them), answer "is it cat or eat?" questions, and get marked.
 * Every step returns the new exam state.
 */
export async function POST(request: Request, { params }: { params: Promise<{ testId: string }> }) {
  const { testId, child: kid } = await child(params);
  if (!kid) return fail("Please pick your profile again.", 401);
  if (!UUID.test(testId)) return fail("Not found.", 404);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request.", 400);
  const input = parsed.data;
  if ((input.action === "submit" || input.action === "mark") && !isTutorConfigured()) return fail(TUTOR_MESSAGES.notSetUp, 503);

  try {
    if (input.action === "start") await startExam(kid, testId);
    else if (input.action === "finish") await finishWriting(kid, testId);
    else if (input.action === "clarify") await clarifyWord(kid, testId, input.id, input.chosen);
    else {
      const stage = input.action === "submit" ? await submitPhotos(kid, testId) : "marking";
      if (stage === "marking") await markExam(kid, testId);
    }
    return Response.json(await getExam(kid, testId));
  } catch (error) {
    if (error instanceof ExamError) return Response.json({ error: error.message, exam: await getExam(kid, testId).catch(() => null) }, { status: 409 });
    console.error("exam step failed", input.action, error);
    return Response.json({ error: "Something went wrong. Please try again.", exam: await getExam(kid, testId).catch(() => null) }, { status: 500 });
  }
}

import { z } from "zod";
import { kidAppSession } from "@/features/kids/settings";
import { PracticeError, checkAnswer, startPractice } from "@/features/materials/practice-server";
import { TUTOR_MESSAGES } from "@/features/tutor/prompt";
import { isTutorConfigured } from "@/features/tutor/service";

// Finding questions in new notes (first time) can take a little while.
export const maxDuration = 60;

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), documentIds: z.array(z.uuid()).min(1).max(30) }),
  z.object({
    action: z.literal("check"),
    attemptId: z.uuid(),
    key: z.string().regex(/^[0-9a-f-]{36}:\d{1,3}$/),
    answer: z.string().max(2000),
    /** The child's last try at this question (a first try that isn't correct can be tried again). */
    final: z.boolean(),
  }),
]);

const fail = (message: string, status: number) => Response.json({ error: message }, { status });

/** Oral practice from the child's study materials: start a round, then check each spoken answer. */
export async function POST(request: Request) {
  const { session, off } = await kidAppSession("practice");
  if (!session) return fail("Please pick your profile again.", 401);
  if (off) return fail("A grown-up has switched this off.", 403);
  if (!isTutorConfigured()) return fail(TUTOR_MESSAGES.notSetUp, 503);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request.", 400);
  const input = parsed.data;
  try {
    if (input.action === "start") return Response.json(await startPractice(session.child, input.documentIds));
    return Response.json(await checkAnswer(session.child, input.attemptId, input.key, input.answer.trim(), input.final));
  } catch (error) {
    if (error instanceof PracticeError) return fail(error.message, 409);
    console.error("practice failed", error);
    return fail("Something went wrong. Please try again.", 500);
  }
}

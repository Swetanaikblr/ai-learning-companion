import { z } from "zod";
import { getKidSession } from "@/features/kids/session";
import { getKidLock } from "@/features/kids/settings";
import { MAX_QUESTION_CHARS, TUTOR_MESSAGES } from "@/features/tutor/prompt";
import { TutorInputError, startTutorTurn } from "@/features/tutor/service";

export const maxDuration = 120;

const body = z.object({
  question: z.string().trim().min(1, TUTOR_MESSAGES.empty).max(MAX_QUESTION_CHARS, TUTOR_MESSAGES.tooLong),
  conversationId: z.uuid().nullish(),
  subjectId: z.uuid().nullish(),
  mode: z.enum(["tutor", "companion"]).default("tutor"),
  greet: z.boolean().default(true),
});

const fail = (message: string, status: number) => Response.json({ error: message }, { status });

/**
 * Kids-mode tutor: answers one question as a stream of newline-delimited JSON
 * events (see TutorEvent). Requires a valid child session on a trusted device.
 */
export async function POST(request: Request) {
  const session = await getKidSession();
  if (!session) return fail("Please pick your profile again.", 401);
  const lock = await getKidLock(session.child);
  if (lock.locked) return fail(lock.message, 403);

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? TUTOR_MESSAGES.failed, 400);

  try {
    const stream = await startTutorTurn({ child: session.child, ...parsed.data, signal: request.signal });
    return new Response(stream, {
      headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
    });
  } catch (error) {
    if (error instanceof TutorInputError) return fail(error.message, error.status);
    console.error("[tutor] request failed:", error instanceof Error ? error.message : error);
    return fail(TUTOR_MESSAGES.failed, 500);
  }
}

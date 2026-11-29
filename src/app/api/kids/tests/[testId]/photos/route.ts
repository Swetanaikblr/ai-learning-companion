import { getKidSession } from "@/features/kids/session";
import { ExamError, addPhoto, getExam, removePhoto } from "@/features/tests/exam";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The browser shrinks photos before sending; this is a safety limit (under Vercel's 4.5 MB body cap). */
const MAX_BYTES = 4 * 1024 * 1024;

const fail = (message: string, status: number) => Response.json({ error: message }, { status });

/** Adds one photo of the answer sheets (raw image bytes in the body). Returns the exam state. */
export async function POST(request: Request, { params }: { params: Promise<{ testId: string }> }) {
  const [{ testId }, session] = await Promise.all([params, getKidSession()]);
  if (!session) return fail("Please pick your profile again.", 401);
  if (!UUID.test(testId)) return fail("Not found.", 404);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return fail("That photo is too big.", 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES) return fail("That photo is too big or empty.", 413);
  try {
    await addPhoto(session.child, testId, bytes);
    return Response.json(await getExam(session.child, testId));
  } catch (error) {
    if (error instanceof ExamError) return fail(error.message, 409);
    throw error;
  }
}

/** Removes a photo (?path=) before the paper is sent. */
export async function DELETE(request: Request, { params }: { params: Promise<{ testId: string }> }) {
  const [{ testId }, session] = await Promise.all([params, getKidSession()]);
  if (!session) return fail("Please pick your profile again.", 401);
  if (!UUID.test(testId)) return fail("Not found.", 404);
  const path = new URL(request.url).searchParams.get("path") ?? "";
  try {
    await removePhoto(session.child, testId, path);
    return Response.json(await getExam(session.child, testId));
  } catch (error) {
    if (error instanceof ExamError) return fail(error.message, 409);
    throw error;
  }
}

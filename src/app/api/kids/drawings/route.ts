import { kidAppSession } from "@/features/kids/settings";
import { DrawingError, MAX_DRAWING_BYTES, deleteDrawing, listDrawings, saveDrawing } from "@/features/draw/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (message: string, status: number) => Response.json({ error: message }, { status });

/** The child's saved drawings (short-lived image links). */
export async function GET() {
  const { session, off } = await kidAppSession("draw");
  if (!session) return fail("Please pick your profile again.", 401);
  if (off) return fail("A grown-up has switched this off.", 403);
  return Response.json({ drawings: await listDrawings(session.child) }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * Saves a drawing: the PNG is the request body. ?id= replaces one of the
 * child's drawings; ?title= names it. Returns the id and the gallery.
 */
export async function POST(request: Request) {
  const { session, off } = await kidAppSession("draw");
  if (!session) return fail("Please pick your profile again.", 401);
  if (off) return fail("A grown-up has switched this off.", 403);
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (id && !UUID.test(id)) return fail("Not found.", 404);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_DRAWING_BYTES) return fail("That drawing is too big to save.", 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  try {
    const saved = await saveDrawing(session.child, bytes, { id, title: url.searchParams.get("title") });
    return Response.json({ id: saved, drawings: await listDrawings(session.child) });
  } catch (error) {
    if (error instanceof DrawingError) return fail(error.message, 400);
    throw error;
  }
}

export async function DELETE(request: Request) {
  const { session, off } = await kidAppSession("draw");
  if (!session) return fail("Please pick your profile again.", 401);
  if (off) return fail("A grown-up has switched this off.", 403);
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!UUID.test(id)) return fail("Not found.", 404);
  try {
    await deleteDrawing(session.child, id);
    return Response.json({ drawings: await listDrawings(session.child) });
  } catch (error) {
    if (error instanceof DrawingError) return fail(error.message, 404);
    throw error;
  }
}

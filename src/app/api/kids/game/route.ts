import { z } from "zod";
import { recordPlay, getAllowance } from "@/features/game/server";
import { kidAppSession } from "@/features/kids/settings";

const fail = (message: string, status: number) => Response.json({ error: message }, { status });

/** Game time left (or when the game opens again). */
export async function GET() {
  const { session, off, settings } = await kidAppSession("game");
  if (!session) return fail("Please pick your profile again.", 401);
  if (off) return fail("A grown-up has switched games off.", 403);
  return Response.json(await getAllowance(session.child.id, { minutes: settings.gameMinutes, lockMinutes: settings.gameLockMinutes }), { headers: { "Cache-Control": "no-store" } });
}

/** A heartbeat while the game is on screen: { seconds } of play (at most a minute). */
export async function POST(request: Request) {
  const { session, off, settings } = await kidAppSession("game");
  if (!session) return fail("Please pick your profile again.", 401);
  if (off) return fail("A grown-up has switched games off.", 403);
  const parsed = z.object({ seconds: z.number().int().min(0).max(60) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request.", 400);
  return Response.json(await recordPlay(session.child.id, parsed.data.seconds, { minutes: settings.gameMinutes, lockMinutes: settings.gameLockMinutes }));
}

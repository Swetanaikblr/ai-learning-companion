import { getKidSession } from "@/features/kids/session";
import { getKidLock, getKidSettings } from "@/features/kids/settings";

/** Break-reminder settings for the signed-in Kids-mode child (set by the parent). */
export async function GET() {
  const session = await getKidSession();
  if (!session) return new Response(null, { status: 401 });
  const s = await getKidSettings(session.child);
  const lock = await getKidLock(session.child, s);
  return Response.json(
    { childId: session.child.id, exerciseEvery: s.exerciseEvery, waterEvery: s.waterEvery, sound: s.sound, moveApp: !s.disabledApps.includes("move"), locked: lock.locked },
    { headers: { "Cache-Control": "no-store" } },
  );
}

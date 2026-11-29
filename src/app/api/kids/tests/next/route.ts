import { getKidSession } from "@/features/kids/session";
import { nextExam } from "@/features/tests/exam";
import { createAdminClient } from "@/lib/supabase/admin";

/** The next exam to ring the alarm for (Kids mode), the server's time, and the companion's voice. */
export async function GET() {
  const session = await getKidSession();
  if (!session) return new Response(null, { status: 401 });
  const [exam, { data: prefs }] = await Promise.all([
    nextExam(session.child),
    createAdminClient().from("child_preferences").select("companion_name, companion_voice, companion_voice_gender, preferred_language").eq("child_id", session.child.id).maybeSingle(),
  ]);
  return Response.json(
    {
      exam,
      now: new Date().toISOString(),
      companion: { name: prefs?.companion_name ?? "Echo", voice: prefs?.companion_voice ?? null, gender: prefs?.companion_voice_gender ?? "female", language: prefs?.preferred_language ?? "en" },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

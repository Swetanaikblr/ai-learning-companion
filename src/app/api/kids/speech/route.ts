import { z } from "zod";
import { CLOUD_VOICES } from "@/features/companion/cloud-voices";
import { MAX_SPEECH_CHARS, SpeechError, isSpeechConfigured, synthesize } from "@/features/companion/speech";
import { getKidSession } from "@/features/kids/session";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;

const body = z.object({
  text: z.string().trim().min(1).max(MAX_SPEECH_CHARS),
  voice: z.enum(CLOUD_VOICES.map((v) => v.name) as [string, ...string[]]),
});

/** Whether the natural voice is available, and its voices. */
export async function GET() {
  return Response.json({ enabled: isSpeechConfigured(), voices: CLOUD_VOICES }, { headers: { "Cache-Control": "private, max-age=300" } });
}

/** Speaks text in a natural voice (WAV). For a Kids-mode child or a signed-in parent (voice previews). */
export async function POST(request: Request) {
  const kid = await getKidSession();
  if (!kid) {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) return new Response(null, { status: 401 });
  }
  if (!isSpeechConfigured()) return new Response(null, { status: 503 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
  try {
    const wav = await synthesize(parsed.data.text, parsed.data.voice);
    return new Response(Buffer.from(wav), { headers: { "Content-Type": "audio/wav", "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof SpeechError) return Response.json({ error: error.message }, { status: error.status });
    console.error("speech failed", error);
    return Response.json({ error: "The natural voice isn't available right now." }, { status: 502 });
  }
}

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { PARENT_SECTIONS } from "@/features/analytics/stats";

const body = z.object({
  id: z.uuid(),
  section: z.enum(Object.keys(PARENT_SECTIONS) as [string, ...string[]]),
  seconds: z.number().int().min(0).max(60),
});

/** A parent's time on a section of the app (heartbeat every ~15 s; time and section only). */
export async function POST(request: Request) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims.sub) return new Response(null, { status: 401 });
  const { error } = await supabase.rpc("record_parent_usage", { p_id: parsed.data.id, p_section: parsed.data.section, p_seconds: parsed.data.seconds });
  if (error) console.error("[parent usage]", error.message);
  return new Response(null, { status: error ? 500 : 204 });
}

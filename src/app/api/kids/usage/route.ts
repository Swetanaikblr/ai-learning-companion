import { z } from "zod";
import { getKidSession } from "@/features/kids/session";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/database";

const MODULES = ["home", "chat", "study", "quiz", "watch", "move", "test", "draw", "practice", "game"] as const;

const body = z.object({
  id: z.uuid(),
  module: z.enum(MODULES),
  seconds: z.number().int().min(0).max(60),
  detail: z
    .object({
      chapterId: z.uuid().optional(),
      chapter: z.string().max(200).optional(),
      subject: z.string().max(100).optional(),
      mode: z.string().max(30).optional(),
      pages: z.array(z.number().int().min(0).max(2000)).max(50).optional(),
    })
    .strict()
    .optional(),
});

/** Kids mode reports on-screen time per module (sent every ~15 s, and once when the page closes). */
export async function POST(request: Request) {
  const session = await getKidSession();
  if (!session) return new Response(null, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const { id, module, seconds, detail } = parsed.data;
  const { error } = await createAdminClient().rpc("record_app_usage", {
    p_id: id,
    p_child_id: session.child.id,
    p_module: module,
    p_seconds: seconds,
    p_detail: (detail ?? {}) as Json,
  });
  if (error) console.error("[usage]", error.message);
  return new Response(null, { status: error ? 500 : 204 });
}

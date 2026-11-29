import { z } from "zod";
import { dayKey } from "@/features/progress/summary";
import { getKidSession } from "@/features/kids/session";
import { createAdminClient } from "@/lib/supabase/admin";

const body = z
  .object({
    /** Glasses of water drunk so far today (the child's running total). */
    glasses: z.number().int().min(0).max(20).optional(),
    /** The study session just gave a water break. */
    waterBreak: z.boolean().optional(),
    /** The child finished a whole Move routine. */
    routineDone: z.boolean().optional(),
  })
  .refine((b) => b.glasses !== undefined || b.waterBreak || b.routineDone, "Nothing to record");

/** Today's water and breaks for the signed-in Kids-mode child (day in the family's timezone). */
async function today(familyTimezone: string | null | undefined) {
  return dayKey(new Date().toISOString(), familyTimezone || "Asia/Kolkata");
}

export async function GET() {
  const session = await getKidSession();
  if (!session) return new Response(null, { status: 401 });
  const day = await today(session.child.families?.timezone);
  const { data } = await createAdminClient().from("wellbeing_days").select("water_glasses, water_breaks").eq("child_id", session.child.id).eq("day", day).maybeSingle();
  return Response.json({ day, glasses: data?.water_glasses ?? 0, breaks: data?.water_breaks ?? 0 });
}

export async function POST(request: Request) {
  const session = await getKidSession();
  if (!session) return new Response(null, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
  const day = await today(session.child.families?.timezone);
  const { data, error } = await createAdminClient().rpc("record_wellbeing", {
    p_child_id: session.child.id,
    p_day: day,
    p_glasses: parsed.data.glasses,
    p_add_break: parsed.data.waterBreak ?? false,
    p_add_routine: parsed.data.routineDone ?? false,
  });
  if (error) {
    console.error("[wellbeing]", error.message);
    return Response.json({ error: "Couldn't save that." }, { status: 500 });
  }
  return Response.json({ day, glasses: data?.water_glasses ?? 0, breaks: data?.water_breaks ?? 0 });
}

import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/types/database";

type ChildRow = Database["public"]["Tables"]["child_profiles"]["Row"];

/** Sends an alert to every parent in the child's family (shown in their notifications). */
export async function alertParents(child: ChildRow, alert: { title: string; body: string; high?: boolean; data?: Record<string, unknown> }) {
  try {
    const admin = createAdminClient();
    const { data: parents } = await admin.from("family_members").select("user_id").eq("family_id", child.family_id).eq("role", "parent");
    const name = child.display_name || child.first_name;
    const rows = (parents ?? [])
      .filter((p): p is { user_id: string } => Boolean(p.user_id))
      .map((p) => ({
        family_id: child.family_id,
        recipient_user_id: p.user_id,
        child_id: child.id,
        type: "system" as const,
        priority: alert.high ? "high" : "normal",
        title: `${name}: ${alert.title}`.slice(0, 200),
        body: alert.body.slice(0, 300),
        data: (alert.data ?? {}) as Json,
      }));
    if (rows.length) await admin.from("notifications").insert(rows);
  } catch (error) {
    console.error("[alerts] could not notify parents:", error instanceof Error ? error.message : error);
  }
}

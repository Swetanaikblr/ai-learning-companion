import { loadAnalytics } from "@/features/analytics/server";
import { requireAdmin } from "@/lib/auth/admin";

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Quote everything; neutralise spreadsheet formulas.
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** The analytics tables as CSV (?kind=children|parents&days=7|30|90). Admins only. */
export async function GET(request: Request) {
  await requireAdmin("/admin/analytics");
  const url = new URL(request.url);
  const days = [7, 30, 90].includes(Number(url.searchParams.get("days"))) ? Number(url.searchParams.get("days")) : 30;
  const kind = url.searchParams.get("kind") === "parents" ? "parents" : "children";
  const a = await loadAnalytics(days);
  const rows =
    kind === "children"
      ? [
          ["Child", "Class", "Status", "Parent email", "Sign-ins", "Minutes", "Sessions", "Avg session (min)", "Avg time away (h)", "Back within a day (%)", "Active days", "Last seen", "Modules (min)"],
          ...a.children.map((c) => [c.name, c.grade, c.status, c.parentEmail, c.signIns, c.minutes, c.sessions, c.avgSessionMinutes, c.avgAwayHours, c.backWithin24h, c.activeDays, c.lastSeen, c.modules.map((m) => `${m.label}: ${m.minutes}`).join("; ")]),
        ]
      : [
          ["Email", "Admin", "Signed up", "Last sign-in", "Children", "Minutes", "Sessions", "Avg session (min)", "Avg time away (h)", "Active days", "Last seen", "Sections (min)"],
          ...a.parents.map((p) => [p.email, p.admin ? "yes" : "", p.signedUp, p.lastSignIn, p.children, p.minutes, p.sessions, p.avgSessionMinutes, p.avgAwayHours, p.activeDays, p.lastSeen, p.sections.map((s) => `${s.label}: ${s.minutes}`).join("; ")]),
        ];
  const csv = rows.map((r) => r.map(cell).join(",")).join("\n");
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="analytics-${kind}-${days}d.csv"`, "Cache-Control": "private, no-store" } });
}

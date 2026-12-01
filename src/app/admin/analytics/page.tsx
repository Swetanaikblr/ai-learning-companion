import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Download, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { loadAnalytics } from "@/features/analytics/server";
import { formatAway, formatDuration } from "@/features/analytics/stats";
import { DayColumns, HBarChart } from "@/features/progress/charts";
import { requireAdmin } from "@/lib/auth/admin";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = { title: "Analytics" };

const RANGES = [7, 30, 90] as const;
const TZ = "Asia/Kolkata";
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit", timeZone: TZ }) : "–");
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: TZ }) : "–");

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
        {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
      </CardContent>
    </Card>
  );
}

async function Analytics({ searchParams }: PageProps<"/admin/analytics">) {
  const [, query] = await Promise.all([requireAdmin("/admin/analytics"), searchParams]);
  const days = RANGES.find((r) => String(r) === query.days) ?? 30;
  const a = await loadAnalytics(days);
  const o = a.overview;
  const dayLabel = (key: string) => {
    const d = new Date(`${key}T12:00:00`);
    return { label: days <= 7 ? d.toLocaleDateString("en-IN", { weekday: "short" }) : d.toLocaleDateString("en-IN", { day: "numeric" }), full: d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }) };
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <nav className="flex rounded-lg border border-border bg-surface p-1" aria-label="Time range">
          {RANGES.map((r) => (
            <Link key={r} href={`/admin/analytics?days=${r}`} aria-current={r === days ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm font-medium", r === days ? "bg-brand-600 text-white" : "text-muted-foreground hover:text-foreground")}>
              {r} days
            </Link>
          ))}
        </nav>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="h-4 w-4" /> Usage only: time, sections and sign-ins. No questions, messages, notes or answers are shown.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Registered accounts" value={String(o.accounts)} hint={`${o.newAccounts} new in ${days} days · ${o.families} families`} />
        <Stat label="Children" value={String(o.childrenActive)} hint={o.childrenRemoved ? `${o.childrenRemoved} removed` : "active profiles"} />
        <Stat label="Active parents" value={String(o.activeParents)} hint={`${formatDuration(o.parentMinutes)} in total`} />
        <Stat label="Active children" value={String(o.activeChildren)} hint={`${o.kidSignIns} Kids-mode sign-ins`} />
        <Stat label="Children's time" value={formatDuration(o.childMinutes)} hint={o.avgChildSession === null ? "no sessions yet" : `${o.avgChildSession} min per session`} />
        <Stat label="Time away (median)" value={formatAway(o.medianChildAway)} hint="between a child's sessions" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Children per day</CardTitle>
            <CardDescription>Minutes children spent in Kids mode each day.</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <DayColumns unit="min" days={a.daily.map((d) => ({ ...dayLabel(d.day), value: d.childMinutes, extra: `${d.activeChildren} child${d.activeChildren === 1 ? "" : "ren"}` }))} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Parents per day</CardTitle>
            <CardDescription>Minutes parents spent in the parent app each day.</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <DayColumns unit="min" days={a.daily.map((d) => ({ ...dayLabel(d.day), value: d.parentMinutes, extra: `${d.activeParents} parent${d.activeParents === 1 ? "" : "s"}` }))} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Children: time by module</CardTitle>
            <CardDescription>Which Kids-mode apps are used most.</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <HBarChart unit="min" empty="No child usage in this period." rows={a.childModules.map((m) => ({ label: m.label, value: m.minutes }))} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Parents: time by section</CardTitle>
            <CardDescription>Which parts of the parent app are used most.</CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <HBarChart unit="min" empty="No parent usage recorded yet (tracking starts with this update)." rows={a.parentSections.map((m) => ({ label: m.label, value: m.minutes }))} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Children</CardTitle>
            <CardDescription>A session ends after 30 minutes away. &ldquo;Back within a day&rdquo; is how often a break lasted less than 24 hours.</CardDescription>
          </div>
          <a href={`/admin/analytics/export?kind=children&days=${days}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <Download className="h-4 w-4" /> CSV
          </a>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-border text-left text-xs text-muted-foreground">
              <tr>
                {["Child", "Parent", "Sign-ins", "Time", "Sessions", "Per session", "Time away (avg)", "Back within a day", "Active days", "Last seen", "Top modules"].map((h) => (
                  <th key={h} className="px-4 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {a.children.map((c) => (
                <tr key={c.id} className={c.status === "removed" ? "opacity-60" : undefined}>
                  <td className="px-4 py-2 font-medium">
                    {c.name} <span className="text-xs text-muted-foreground">{c.grade ? `Class ${c.grade}` : ""}</span> {c.status === "removed" ? <Badge>removed</Badge> : null}
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">{c.parentEmail}</td>
                  <td className="px-4 py-2 tabular-nums">{c.signIns}</td>
                  <td className="px-4 py-2 tabular-nums">{formatDuration(c.minutes)}</td>
                  <td className="px-4 py-2 tabular-nums">{c.sessions}</td>
                  <td className="px-4 py-2 tabular-nums">{c.avgSessionMinutes === null ? "–" : `${c.avgSessionMinutes} min`}</td>
                  <td className="px-4 py-2 tabular-nums">{formatAway(c.avgAwayHours)}</td>
                  <td className="px-4 py-2 tabular-nums">{c.backWithin24h === null ? "–" : `${c.backWithin24h}%`}</td>
                  <td className="px-4 py-2 tabular-nums">{c.activeDays}</td>
                  <td className="px-4 py-2 text-muted-foreground">{when(c.lastSeen)}</td>
                  <td className="px-4 py-2 text-xs text-muted-foreground">{c.modules.slice(0, 3).map((m) => `${m.label} ${m.minutes}m`).join(" · ") || "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Parents (registered accounts)</CardTitle>
            <CardDescription>Time in the parent app is counted from this update onwards.</CardDescription>
          </div>
          <a href={`/admin/analytics/export?kind=parents&days=${days}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <Download className="h-4 w-4" /> CSV
          </a>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-border text-left text-xs text-muted-foreground">
              <tr>
                {["Email", "Signed up", "Last sign-in", "Children", "Time", "Sessions", "Per session", "Time away (avg)", "Active days", "Top sections"].map((h) => (
                  <th key={h} className="px-4 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {a.parents.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2 font-medium">
                    {p.email} {p.admin ? <Badge tone="brand">admin</Badge> : null}
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">{date(p.signedUp)}</td>
                  <td className="px-4 py-2 text-muted-foreground">{when(p.lastSignIn)}</td>
                  <td className="px-4 py-2 tabular-nums">{p.children}</td>
                  <td className="px-4 py-2 tabular-nums">{formatDuration(p.minutes)}</td>
                  <td className="px-4 py-2 tabular-nums">{p.sessions}</td>
                  <td className="px-4 py-2 tabular-nums">{p.avgSessionMinutes === null ? "–" : `${p.avgSessionMinutes} min`}</td>
                  <td className="px-4 py-2 tabular-nums">{formatAway(p.avgAwayHours)}</td>
                  <td className="px-4 py-2 tabular-nums">{p.activeDays}</td>
                  <td className="px-4 py-2 text-xs text-muted-foreground">{p.sections.slice(0, 3).map((s) => `${s.label} ${s.minutes}m`).join(" · ") || "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

export default function AnalyticsPage(props: PageProps<"/admin/analytics">) {
  return (
    <>
      <PageHeader title="Analytics" description="How the app is used: accounts, time spent by parents and children, modules visited, sign-ins and how often children come back." />
      <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
        <Analytics {...props} />
      </Suspense>
    </>
  );
}

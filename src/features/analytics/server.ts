import "server-only";
import { MODULE_LABELS, dayKey, lastDays } from "@/features/progress/summary";
import { createAdminClient } from "@/lib/supabase/admin";
import { PARENT_SECTIONS, personStats, type PersonStats, type UsageRow } from "./stats";

/*
 * Admin analytics: accounts, time spent, modules visited, sign-ins and how
 * often children come back. Usage numbers only: no messages, questions,
 * uploads or answers are read. Platform admins only (checked by the page).
 */

const TZ = "Asia/Kolkata";

/** Reads every row of a query in pages (the API returns at most 1,000 at a time). */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, cap = 50_000) {
  const out: T[] = [];
  for (let from = 0; from < cap; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export interface ParentRow extends PersonStats {
  id: string;
  email: string;
  signedUp: string;
  lastSignIn: string | null;
  children: number;
  admin: boolean;
  sections: { label: string; minutes: number }[];
}
export interface ChildRow extends PersonStats {
  id: string;
  name: string;
  grade: number | null;
  parentEmail: string;
  status: "active" | "removed";
  signIns: number;
  modules: { label: string; minutes: number }[];
}

export async function loadAnalytics(days: number) {
  const admin = createAdminClient();
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const dayOf = (iso: string) => dayKey(iso, TZ);

  const usersPromise = (async () => {
    const users: { id: string; email: string; created_at: string; last_sign_in_at: string | null }[] = [];
    for (let page = 1; page < 50; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw new Error(error.message);
      users.push(...data.users.map((u) => ({ id: u.id, email: u.email ?? "(no email)", created_at: u.created_at, last_sign_in_at: u.last_sign_in_at ?? null })));
      if (data.users.length < 1000) break;
    }
    return users;
  })();

  const [users, { data: admins }, { data: members }, { data: children }, childUsage, parentUsage, signIns] = await Promise.all([
    usersPromise,
    admin.from("platform_admins").select("user_id"),
    admin.from("family_members").select("user_id, family_id, role").eq("role", "parent"),
    admin.from("child_profiles").select("id, first_name, display_name, grade_id, family_id, is_active, deleted_at, created_at"),
    all<UsageRow & { child_id: string; module: string }>((a, b) => admin.from("app_usage").select("child_id, module, started_at, last_seen_at, active_seconds").gte("started_at", since).order("started_at").range(a, b)),
    all<UsageRow & { user_id: string; section: string }>((a, b) => admin.from("parent_usage").select("user_id, section, started_at, last_seen_at, active_seconds").gte("started_at", since).order("started_at").range(a, b)),
    all<{ child_id: string; created_at: string }>((a, b) => admin.from("kid_sign_ins").select("child_id, created_at").gte("created_at", since).order("created_at").range(a, b)),
  ]);

  const adminIds = new Set((admins ?? []).map((a) => a.user_id));
  const familyOf = new Map((members ?? []).map((m) => [m.user_id, m.family_id]));
  const parentsOfFamily = new Map<string, string[]>();
  for (const u of users) {
    const fam = familyOf.get(u.id);
    if (fam) parentsOfFamily.set(fam, [...(parentsOfFamily.get(fam) ?? []), u.email]);
  }
  const group = <T, K>(rows: T[], key: (r: T) => K) => {
    const m = new Map<K, T[]>();
    for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
    return m;
  };
  const byLabel = (rows: (UsageRow & { k: string })[], labels: Record<string, string>) =>
    [...group(rows, (r) => r.k).entries()]
      .map(([k, rs]) => ({ label: labels[k] ?? k, minutes: Math.round(rs.reduce((n, r) => n + r.active_seconds, 0) / 60) }))
      .filter((x) => x.minutes > 0)
      .sort((a, b) => b.minutes - a.minutes);

  // Parents
  const parentUsageBy = group(parentUsage, (r) => r.user_id);
  const childCountBy = new Map<string, number>();
  for (const c of children ?? []) if (c.is_active) childCountBy.set(c.family_id, (childCountBy.get(c.family_id) ?? 0) + 1);
  const parents: ParentRow[] = users
    .map((u) => {
      const rows = parentUsageBy.get(u.id) ?? [];
      const fam = familyOf.get(u.id);
      return {
        id: u.id,
        email: u.email,
        signedUp: u.created_at,
        lastSignIn: u.last_sign_in_at,
        children: fam ? childCountBy.get(fam) ?? 0 : 0,
        admin: adminIds.has(u.id),
        sections: byLabel(rows.map((r) => ({ ...r, k: r.section })), PARENT_SECTIONS),
        ...personStats(rows, dayOf),
      };
    })
    .sort((a, b) => b.minutes - a.minutes || b.signedUp.localeCompare(a.signedUp));

  // Children
  const childUsageBy = group(childUsage, (r) => r.child_id);
  const signInsBy = group(signIns, (r) => r.child_id);
  const kids: ChildRow[] = (children ?? [])
    .map((c) => {
      const rows = childUsageBy.get(c.id) ?? [];
      return {
        id: c.id,
        name: c.display_name || c.first_name,
        grade: c.grade_id,
        parentEmail: (parentsOfFamily.get(c.family_id) ?? ["–"]).join(", "),
        status: (c.deleted_at || !c.is_active ? "removed" : "active") as ChildRow["status"],
        signIns: signInsBy.get(c.id)?.length ?? 0,
        modules: byLabel(rows.map((r) => ({ ...r, k: r.module })), MODULE_LABELS),
        ...personStats(rows, dayOf),
      };
    })
    .sort((a, b) => b.minutes - a.minutes);

  // Per day, and overall
  const keys = lastDays(days, TZ);
  const daily = keys.map((k) => {
    const c = childUsage.filter((r) => dayOf(r.started_at) === k);
    const p = parentUsage.filter((r) => dayOf(r.started_at) === k);
    return {
      day: k,
      childMinutes: Math.round(c.reduce((n, r) => n + r.active_seconds, 0) / 60),
      parentMinutes: Math.round(p.reduce((n, r) => n + r.active_seconds, 0) / 60),
      activeChildren: new Set(c.map((r) => r.child_id)).size,
      activeParents: new Set(p.map((r) => r.user_id)).size,
    };
  });
  const activeKids = kids.filter((k) => k.minutes > 0);
  const aways = activeKids.map((k) => k.avgAwayHours).filter((x): x is number => x !== null).sort((a, b) => a - b);
  const sessionLengths = activeKids.map((k) => k.avgSessionMinutes).filter((x): x is number => x !== null);

  return {
    days,
    overview: {
      accounts: users.length,
      newAccounts: users.filter((u) => u.created_at >= since).length,
      families: new Set((members ?? []).map((m) => m.family_id)).size,
      childrenActive: (children ?? []).filter((c) => c.is_active).length,
      childrenRemoved: (children ?? []).filter((c) => c.deleted_at).length,
      activeParents: parents.filter((p) => p.minutes > 0).length,
      activeChildren: activeKids.length,
      kidSignIns: signIns.length,
      parentMinutes: parents.reduce((n, p) => n + p.minutes, 0),
      childMinutes: kids.reduce((n, k) => n + k.minutes, 0),
      avgChildSession: sessionLengths.length ? Math.round((sessionLengths.reduce((a, b) => a + b, 0) / sessionLengths.length) * 10) / 10 : null,
      medianChildAway: aways.length ? aways[Math.floor(aways.length / 2)] : null,
    },
    daily,
    childModules: byLabel(childUsage.map((r) => ({ ...r, k: r.module })), MODULE_LABELS),
    parentSections: byLabel(parentUsage.map((r) => ({ ...r, k: r.section })), PARENT_SECTIONS),
    parents,
    children: kids,
  };
}

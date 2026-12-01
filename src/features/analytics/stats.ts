// Usage analytics for the admin panel (pure): sessions, time away and return
// rates from usage rows. Works only on times and durations, never content.

export const PARENT_SECTIONS: Record<string, string> = {
  family: "Family page",
  child_profile: "Child profile",
  progress: "Learning dashboard",
  tests: "Tests",
  videos: "Videos",
  materials: "Study materials",
  apps: "Apps & limits",
  help: "Help & guide",
  settings: "Settings",
  add_child: "Add child",
  onboarding: "Onboarding",
  other: "Other",
};

/** Which part of the parent app a page belongs to. */
export function parentSection(pathname: string) {
  if (pathname === "/dashboard") return "family";
  if (pathname === "/children/new") return "add_child";
  const m = /^\/(?:children\/[^/]+\/)?(progress|tests|videos|materials|apps)(\/|$)/.exec(pathname);
  if (m) return m[1];
  if (/^\/children\/[^/]+\/?$/.test(pathname)) return "child_profile";
  if (pathname.startsWith("/help")) return "help";
  if (pathname.startsWith("/settings")) return "settings";
  if (pathname.startsWith("/onboarding")) return "onboarding";
  return "other";
}

export interface UsageRow {
  started_at: string;
  last_seen_at: string;
  active_seconds: number;
}
export interface Session {
  start: number;
  end: number;
  seconds: number;
}

/** Visits closer together than `gapMinutes` belong to the same session. */
export function sessionize(rows: UsageRow[], gapMinutes = 30): Session[] {
  const visits = rows
    .map((r) => ({ start: Date.parse(r.started_at), end: Math.max(Date.parse(r.last_seen_at), Date.parse(r.started_at)), seconds: r.active_seconds }))
    .filter((v) => Number.isFinite(v.start))
    .sort((a, b) => a.start - b.start);
  const sessions: Session[] = [];
  for (const v of visits) {
    const last = sessions.at(-1);
    if (last && v.start - last.end <= gapMinutes * 60_000) {
      last.end = Math.max(last.end, v.end);
      last.seconds += v.seconds;
    } else sessions.push({ ...v });
  }
  return sessions;
}

export interface PersonStats {
  minutes: number;
  sessions: number;
  /** Average minutes per session. */
  avgSessionMinutes: number | null;
  /** Average hours away between one session and the next. */
  avgAwayHours: number | null;
  medianAwayHours: number | null;
  /** Share of breaks after which they came back within 24 hours (0-100). */
  backWithin24h: number | null;
  activeDays: number;
  lastSeen: string | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function personStats(rows: UsageRow[], dayOf: (iso: string) => string, gapMinutes = 30): PersonStats {
  const sessions = sessionize(rows, gapMinutes);
  const seconds = rows.reduce((n, r) => n + r.active_seconds, 0);
  const gaps = sessions.slice(1).map((s, i) => (s.start - sessions[i].end) / 3_600_000);
  const sorted = [...gaps].sort((a, b) => a - b);
  const median = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : null;
  const last = sessions.at(-1);
  return {
    minutes: Math.round(seconds / 60),
    sessions: sessions.length,
    avgSessionMinutes: sessions.length ? round1(seconds / 60 / sessions.length) : null,
    avgAwayHours: gaps.length ? round1(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null,
    medianAwayHours: median === null ? null : round1(median),
    backWithin24h: gaps.length ? Math.round((gaps.filter((g) => g <= 24).length / gaps.length) * 100) : null,
    activeDays: new Set(rows.map((r) => dayOf(r.started_at))).size,
    lastSeen: last ? new Date(last.end).toISOString() : null,
  };
}

/** "45 min", "2 h 5 min". */
export function formatDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** "3 h", "1.5 days". */
export function formatAway(hours: number | null) {
  if (hours === null) return "–";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${round1(hours)} h`;
  return `${round1(hours / 24)} days`;
}

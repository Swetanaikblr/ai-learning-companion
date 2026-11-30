// Daily screen time and quiet hours (pure): is Kids mode resting right now?

/** "21:30" or "21:30:00" -> minutes after midnight (null if not a time). */
export function minutesOf(time: string | null | undefined) {
  const m = /^(\d{1,2}):(\d{2})/.exec(time ?? "");
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

/** Minutes after midnight now, in the family's timezone. */
export function nowMinutes(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

/** Inside quiet hours? Handles hours that run past midnight (e.g. 21:00 to 07:00). */
export function inQuietHours(nowMin: number, start: string | null | undefined, end: string | null | undefined) {
  const s = minutesOf(start);
  const e = minutesOf(end);
  if (s === null || e === null || s === e) return false;
  return s < e ? nowMin >= s && nowMin < e : nowMin >= s || nowMin < e;
}

export const formatTime = (time: string) => {
  const m = minutesOf(time) ?? 0;
  const h = Math.floor(m / 60);
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

export type KidLock = { locked: false } | { locked: true; reason: "quiet" | "screen"; message: string };

export function lockState(opts: { nowMin: number; quietStart: string | null; quietEnd: string | null; limitMinutes: number | null; usedMinutes: number }): KidLock {
  if (inQuietHours(opts.nowMin, opts.quietStart, opts.quietEnd)) {
    return { locked: true, reason: "quiet", message: `It's quiet time until ${formatTime(opts.quietEnd!)}. Time to rest!` };
  }
  if (opts.limitMinutes && opts.usedMinutes >= opts.limitMinutes) {
    return { locked: true, reason: "screen", message: `You've used your ${opts.limitMinutes} minutes for today. See you tomorrow!` };
  }
  return { locked: false };
}

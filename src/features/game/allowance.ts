// Game time limits (pure): play for `minutes`, then the game locks for
// `lockMinutes`. A long enough rest also starts a fresh allowance.

export interface AllowanceState {
  played_seconds: number;
  last_beat_at: string | null;
  locked_until: string | null;
}
export interface Limits {
  minutes: number;
  lockMinutes: number;
}
export interface Allowance {
  locked: boolean;
  lockedUntil: string | null;
  remainingSeconds: number;
}

/** The state as it stands now: expired locks lifted, a long rest resets the play time. */
export function normalise(state: AllowanceState | null, now: Date, limits: Limits): AllowanceState {
  const s: AllowanceState = state ? { ...state } : { played_seconds: 0, last_beat_at: null, locked_until: null };
  if (s.locked_until && new Date(s.locked_until) <= now) {
    s.locked_until = null;
    s.played_seconds = 0;
  }
  if (!s.locked_until && s.last_beat_at && now.getTime() - new Date(s.last_beat_at).getTime() >= limits.lockMinutes * 60_000) s.played_seconds = 0;
  return s;
}

export function allowanceOf(state: AllowanceState, now: Date, limits: Limits): Allowance {
  if (state.locked_until && new Date(state.locked_until) > now) return { locked: true, lockedUntil: state.locked_until, remainingSeconds: 0 };
  return { locked: false, lockedUntil: null, remainingSeconds: Math.max(0, limits.minutes * 60 - state.played_seconds) };
}

/**
 * Adds play time from a heartbeat. Credit is capped by the real time since the
 * last heartbeat (plus a little grace), so the browser can't claim extra.
 * Reaching the limit starts the lock.
 */
export function addPlay(state: AllowanceState, seconds: number, now: Date, limits: Limits): AllowanceState {
  const s = normalise(state, now, limits);
  if (s.locked_until) return s;
  const sinceLast = s.last_beat_at ? (now.getTime() - new Date(s.last_beat_at).getTime()) / 1000 + 5 : 60;
  const credit = Math.max(0, Math.min(seconds, 60, sinceLast));
  const played = s.played_seconds + Math.round(credit);
  if (played >= limits.minutes * 60) return { played_seconds: 0, last_beat_at: now.toISOString(), locked_until: new Date(now.getTime() + limits.lockMinutes * 60_000).toISOString() };
  return { played_seconds: played, last_beat_at: now.toISOString(), locked_until: null };
}

export function formatClock(iso: string, timeZone: string) {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone });
}

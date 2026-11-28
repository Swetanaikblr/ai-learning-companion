// Timetable helpers that understand activities crossing midnight
// (e.g. Sleep 22:00 → 07:00 means "until 7 am the next day").

export interface TimeBlock {
  start_time: string;
  end_time: string;
}

const hm = (t: string) => t.slice(0, 5);

/** An end time earlier than the start time means the activity ends the next day. */
export function isOvernight(block: TimeBlock) {
  return hm(block.end_time) < hm(block.start_time);
}

/** Is this block happening at `now` ("HH:MM")? `fromYesterday` blocks only count after midnight. */
export function isHappening(block: TimeBlock, now: string, fromYesterday = false) {
  const start = hm(block.start_time);
  const end = hm(block.end_time);
  if (fromYesterday) return isOvernight(block) && now < end;
  return isOvernight(block) ? now >= start : start <= now && now < end;
}

/** What is happening now: one of today's blocks, or last night's overnight block still running. */
export function currentBlock<T extends TimeBlock>(today: T[], yesterday: T[], now: string): T | null {
  return yesterday.find((b) => isHappening(b, now, true)) ?? today.find((b) => isHappening(b, now)) ?? null;
}

/** The next block starting later today. */
export function nextBlock<T extends TimeBlock>(today: T[], now: string): T | null {
  return [...today].sort((a, b) => hm(a.start_time).localeCompare(hm(b.start_time))).find((b) => hm(b.start_time) > now) ?? null;
}

/** Finished for today (overnight blocks are never finished on the day they start). */
export function isDone(block: TimeBlock, now: string) {
  return !isOvernight(block) && hm(block.end_time) <= now;
}

/** "22:00–07:00 (next day)". */
export function blockRange(block: TimeBlock) {
  return `${hm(block.start_time)}–${hm(block.end_time)}${isOvernight(block) ? " (next day)" : ""}`;
}

/** The ISO weekday (1 = Mon … 7 = Sun) before `day`. */
export function previousDay(day: number) {
  return day === 1 ? 7 : day - 1;
}

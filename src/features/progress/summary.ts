// Pure aggregation for the parent's learning dashboard (testable without a database).
import { classifyMessage, type ChatTopic } from "@/features/companion/topics";

export const MODULE_LABELS: Record<string, string> = {
  home: "Home & voice chat",
  chat: "Chat with companion",
  study: "Study (chapters & help)",
  quiz: "Quizzes",
  watch: "Videos",
  move: "Move breaks",
  test: "Tests",
  draw: "Drawing",
  practice: "Oral practice",
  game: "Games",
};

export interface UsageRow {
  module: string;
  detail: Record<string, unknown> | null;
  started_at: string;
  active_seconds: number;
}

export interface MessageRow {
  role: string;
  content: string;
  content_blocks: unknown;
  created_at: string;
}

/** One day's water and breaks (from wellbeing_days). */
export interface WellbeingRow {
  day: string;
  water_glasses: number;
  water_breaks: number;
  exercise_routines: number;
}

export const WATER_GOAL = 8;

/** A finished quiz (from quiz_attempts + quizzes). */
export interface QuizRow {
  chapter_id: string | null;
  title: string;
  percentage: number;
  submitted_at: string;
  subject?: string | null;
}

/** Apps counted as hobbies and play (not studying). */
export const HOBBY_MODULES = ["draw", "move", "watch", "game"] as const;

export interface ChapterProgress {
  key: string;
  subject: string;
  chapter: string;
  pages: number;
  minutes: number;
  modes: string[];
  understanding: number | null;
  checks: number;
  lastStudied: string;
  /** Latest quiz score on this chapter (%), and how many quizzes. */
  quiz: number | null;
  quizzes: number;
}

/** "2026-11-28" for an instant, in the family's timezone. */
export function dayKey(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/** The last `days` day keys (oldest first), ending today in the family's timezone. */
export function lastDays(days: number, timeZone: string, now = new Date()) {
  return Array.from({ length: days }, (_, i) => dayKey(new Date(now.getTime() - (days - 1 - i) * 86_400_000).toISOString(), timeZone));
}

export function summarize(
  usage: UsageRow[],
  messages: MessageRow[],
  options: { days: number; timeZone: string; dailyGoalMinutes: number; now?: Date; wellbeing?: WellbeingRow[]; quizzes?: QuizRow[] },
) {
  const { days, timeZone } = options;
  const keys = lastDays(days, timeZone, options.now);
  const today = keys.at(-1)!;
  const studying = (u: UsageRow) => u.module === "study" && (u.detail?.mode as string | undefined) !== "break";

  // Time
  const byModule = new Map<string, number>();
  const byDay = new Map<string, number>(keys.map((k) => [k, 0]));
  const studyByDay = new Map<string, number>(keys.map((k) => [k, 0]));
  for (const u of usage) {
    const k = dayKey(u.started_at, timeZone);
    if (!byDay.has(k)) continue;
    byModule.set(u.module, (byModule.get(u.module) ?? 0) + u.active_seconds);
    byDay.set(k, (byDay.get(k) ?? 0) + u.active_seconds);
    if (studying(u)) studyByDay.set(k, (studyByDay.get(k) ?? 0) + u.active_seconds);
  }
  const totalSeconds = [...byDay.values()].reduce((a, b) => a + b, 0);
  const modules = [...byModule.entries()]
    .map(([module, seconds]) => ({ module, label: MODULE_LABELS[module] ?? module, minutes: Math.round(seconds / 60), share: totalSeconds ? seconds / totalSeconds : 0 }))
    .filter((m) => m.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes);
  const daily = keys.map((k) => ({ day: k, minutes: Math.round((byDay.get(k) ?? 0) / 60), studyMinutes: Math.round((studyByDay.get(k) ?? 0) / 60) }));

  // Questions (what the child typed or said)
  const questions = messages.filter((m) => m.role === "user" && keys.includes(dayKey(m.created_at, timeZone)));
  const topics: Record<ChatTopic, number> = { study: 0, curiosity: 0, feelings: 0, fun: 0, chat: 0 };
  let concerns = 0;
  for (const q of questions) {
    const meta = (q.content_blocks ?? {}) as { topic?: ChatTopic; concern?: unknown; mode?: string };
    const sorted = meta.topic ? { topic: meta.topic, concern: meta.concern } : classifyMessage(q.content);
    topics[sorted.topic] += 1;
    if (sorted.concern) concerns += 1;
  }

  // Learning: chapters studied (from study visits) and understanding checks (from study chats)
  const chapters = new Map<string, ChapterProgress>();
  const chapterFor = (key: string, subject: string, chapter: string, at: string) => {
    const existing = chapters.get(key);
    if (existing) {
      if (at > existing.lastStudied) existing.lastStudied = at;
      return existing;
    }
    const created: ChapterProgress = { key, subject, chapter, pages: 0, minutes: 0, modes: [], understanding: null, checks: 0, lastStudied: at, quiz: null, quizzes: 0 };
    chapters.set(key, created);
    return created;
  };
  const pagesSeen = new Map<string, Set<number>>();
  for (const u of usage) {
    const d = u.detail ?? {};
    if (u.module !== "study" || typeof d.chapterId !== "string" || !keys.includes(dayKey(u.started_at, timeZone))) continue;
    const c = chapterFor(d.chapterId, String(d.subject ?? ""), String(d.chapter ?? "Chapter"), u.started_at);
    if (d.mode !== "break") c.minutes += u.active_seconds / 60;
    if (typeof d.mode === "string" && !["break", "choosing"].includes(d.mode) && !c.modes.includes(d.mode)) c.modes.push(d.mode);
    const set = pagesSeen.get(d.chapterId) ?? new Set<number>();
    for (const p of (d.pages as number[] | undefined) ?? []) set.add(p);
    pagesSeen.set(d.chapterId, set);
  }
  const scores = new Map<string, number[]>();
  for (const m of messages) {
    const b = (m.content_blocks ?? {}) as { assessment?: { score?: number }; study?: { chapter?: number; chapter_title?: string } };
    if (m.role !== "assistant" || typeof b.assessment?.score !== "number" || !b.study?.chapter_title) continue;
    if (!keys.includes(dayKey(m.created_at, timeZone))) continue;
    const label = `Ch ${b.study.chapter}: ${b.study.chapter_title}`;
    const match = [...chapters.values()].find((c) => c.chapter === label);
    const c = match ?? chapterFor(`title:${label}`, "", label, m.created_at);
    scores.set(c.key, [...(scores.get(c.key) ?? []), b.assessment.score]);
  }
  for (const c of chapters.values()) {
    c.pages = pagesSeen.get(c.key)?.size ?? 0;
    c.minutes = Math.round(c.minutes);
    const s = scores.get(c.key) ?? [];
    c.checks = s.length;
    c.understanding = s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length) : null;
  }
  // Quizzes (oldest first, so the latest score wins)
  const quizzes = (options.quizzes ?? []).filter((q) => keys.includes(dayKey(q.submitted_at, timeZone))).sort((a, b) => a.submitted_at.localeCompare(b.submitted_at));
  for (const q of quizzes) {
    const c = q.chapter_id && chapters.has(q.chapter_id) ? chapters.get(q.chapter_id)! : chapterFor(q.chapter_id ?? `quiz:${q.title}`, "", q.title, q.submitted_at);
    c.quiz = Math.round(q.percentage);
    c.quizzes += 1;
    if (q.submitted_at > c.lastStudied) c.lastStudied = q.submitted_at;
  }
  const chapterList = [...chapters.values()].sort((a, b) => b.lastStudied.localeCompare(a.lastStudied));

  // Subjects studied: study time by subject, chapters and quizzes per subject.
  const bySubject = new Map<string, { minutes: number; chapters: Set<string>; quizzes: number }>();
  const subjectEntry = (name: string) => {
    const e = bySubject.get(name) ?? { minutes: 0, chapters: new Set<string>(), quizzes: 0 };
    bySubject.set(name, e);
    return e;
  };
  for (const u of usage) {
    const subject = typeof u.detail?.subject === "string" ? (u.detail.subject as string) : "";
    if (!subject || !keys.includes(dayKey(u.started_at, timeZone)) || (u.detail?.mode as string | undefined) === "break") continue;
    subjectEntry(subject).minutes += u.active_seconds / 60;
  }
  for (const c of chapterList) if (c.subject) subjectEntry(c.subject).chapters.add(c.key);
  for (const q of quizzes) if (q.subject) subjectEntry(q.subject).quizzes += 1;
  const subjects = [...bySubject.entries()]
    .map(([name, e]) => ({ name, minutes: Math.round(e.minutes), chapters: e.chapters.size, quizzes: e.quizzes }))
    .sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name));

  // Hobbies and play: drawing, Move, videos and games.
  const hobbyItems = HOBBY_MODULES.map((m) => ({ module: m, label: MODULE_LABELS[m] ?? m, minutes: Math.round((byModule.get(m) ?? 0) / 60) }));
  const allScores = [...scores.values()].flat();

  // Water, breaks and exercise (exercise minutes = Move time while a routine was running)
  const wellbeingByDay = new Map((options.wellbeing ?? []).map((w) => [w.day, w]));
  const exerciseByDay = new Map<string, number>(keys.map((k) => [k, 0]));
  for (const u of usage) {
    const k = dayKey(u.started_at, timeZone);
    if (u.module === "move" && (u.detail?.mode as string | undefined) === "exercise" && exerciseByDay.has(k)) {
      exerciseByDay.set(k, (exerciseByDay.get(k) ?? 0) + u.active_seconds);
    }
  }
  const wellbeingDaily = keys.map((k) => ({
    day: k,
    glasses: wellbeingByDay.get(k)?.water_glasses ?? 0,
    breaks: wellbeingByDay.get(k)?.water_breaks ?? 0,
    routines: wellbeingByDay.get(k)?.exercise_routines ?? 0,
    exerciseMinutes: Math.round((exerciseByDay.get(k) ?? 0) / 60),
  }));
  const loggedWater = wellbeingDaily.filter((d) => d.glasses > 0);

  return {
    totalMinutes: Math.round(totalSeconds / 60),
    studyMinutes: daily.reduce((n, d) => n + d.studyMinutes, 0),
    todayStudyMinutes: daily.find((d) => d.day === today)?.studyMinutes ?? 0,
    dailyGoalMinutes: options.dailyGoalMinutes,
    activeDays: daily.filter((d) => d.minutes > 0).length,
    modules,
    daily,
    subjects,
    hobbies: { minutes: hobbyItems.reduce((n, h) => n + h.minutes, 0), items: hobbyItems },
    questions: { total: questions.length, topics, concerns },
    chapters: chapterList,
    pagesStudied: chapterList.reduce((n, c) => n + c.pages, 0),
    understanding: allScores.length ? Math.round(allScores.reduce((a, b) => a + b, 0) / allScores.length) : null,
    quizzes: {
      taken: quizzes.length,
      average: quizzes.length ? Math.round(quizzes.reduce((n, q) => n + q.percentage, 0) / quizzes.length) : null,
    },
    wellbeing: {
      daily: wellbeingDaily,
      waterBreaks: wellbeingDaily.reduce((n, d) => n + d.breaks, 0),
      routines: wellbeingDaily.reduce((n, d) => n + d.routines, 0),
      exerciseMinutes: wellbeingDaily.reduce((n, d) => n + d.exerciseMinutes, 0),
      /** Average glasses on days water was logged (null if never logged). */
      averageGlasses: loggedWater.length ? Math.round((loggedWater.reduce((n, d) => n + d.glasses, 0) / loggedWater.length) * 10) / 10 : null,
      todayGlasses: wellbeingDaily.at(-1)?.glasses ?? 0,
    },
  };
}

export type ProgressSummary = ReturnType<typeof summarize>;

/** A few plain sentences for the parent: what happened and how learning is going. */
export function insights(s: ProgressSummary, name: string, days: number) {
  const out: string[] = [];
  const period = days === 1 ? "today" : `in the last ${days} days`;
  if (!s.totalMinutes) return [`${name} hasn't used the app ${period}.`];
  const top = s.modules[0];
  out.push(
    `${name} used the app for ${formatMinutes(s.totalMinutes)} ${period}${days > 1 ? `, on ${s.activeDays} of ${days} days` : ""}${top ? `, mostly ${top.label.toLowerCase()} (${Math.round(top.share * 100)}%)` : ""}.`,
  );
  if (s.studyMinutes) out.push(`Study time: ${formatMinutes(s.studyMinutes)}${s.pagesStudied ? `, covering ${s.pagesStudied} book page${s.pagesStudied === 1 ? "" : "s"}` : ""}.`);
  if (s.understanding !== null) {
    out.push(
      s.understanding >= 80
        ? `Understanding is strong: ${name} explained pages back with an average of ${s.understanding}%.`
        : s.understanding >= 60
          ? `Understanding is on track (average ${s.understanding}%); a few ideas needed help.`
          : `Understanding needs support (average ${s.understanding}%); revisiting chapters together could help.`,
    );
  }
  if (s.quizzes.taken) {
    out.push(`${name} took ${s.quizzes.taken} quiz${s.quizzes.taken === 1 ? "" : "zes"} with an average score of ${s.quizzes.average}%${s.quizzes.average! >= 80 ? ". Great results!" : s.quizzes.average! < 50 ? "; reviewing those chapters together could help." : "."}`);
  }
  if (s.questions.total) {
    const main = (Object.entries(s.questions.topics) as [ChatTopic, number][]).sort((a, b) => b[1] - a[1])[0];
    out.push(`${name} asked ${s.questions.total} question${s.questions.total === 1 ? "" : "s"}, mostly about ${main[0] === "chat" ? "everyday chat" : main[0]}.`);
  }
  const w = s.wellbeing;
  const health: string[] = [];
  if (w.waterBreaks) health.push(`took ${w.waterBreaks} water break${w.waterBreaks === 1 ? "" : "s"}`);
  if (w.averageGlasses !== null) health.push(`drank about ${w.averageGlasses} glass${w.averageGlasses === 1 ? "" : "es"} of water a day${w.averageGlasses < WATER_GOAL / 2 ? " (could drink more)" : ""}`);
  if (w.exerciseMinutes || w.routines) health.push(`exercised for ${formatMinutes(w.exerciseMinutes)}${w.routines ? ` and finished ${w.routines} full Move routine${w.routines === 1 ? "" : "s"}` : ""}`);
  if (health.length) out.push(`${name} ${health.join(", ")}.`);
  if (s.questions.concerns) out.push(`⚠ ${s.questions.concerns} message${s.questions.concerns === 1 ? "" : "s"} may need your attention; see below.`);
  return out;
}

export function formatMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

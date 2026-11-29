// The parent learning dashboard's numbers.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { dayKey, formatMinutes, insights, lastDays, summarize, type MessageRow, type UsageRow } from "../../src/features/progress/summary";

const NOW = new Date("2026-11-28T12:00:00Z"); // 5:30 pm in India
const TZ = "Asia/Kolkata";
const at = (daysAgo: number, hourUtc = 10) => new Date(Date.UTC(2026, 10, 28 - daysAgo, hourUtc)).toISOString();

const usage: UsageRow[] = [
  { module: "home", detail: {}, started_at: at(0), active_seconds: 600 },
  { module: "study", detail: { chapterId: "c1", chapter: "Ch 1: Crops", subject: "Science", mode: "explain", pages: [9, 10] }, started_at: at(0), active_seconds: 1200 },
  { module: "study", detail: { chapterId: "c1", chapter: "Ch 1: Crops", subject: "Science", mode: "break", pages: [] }, started_at: at(0), active_seconds: 300 },
  { module: "study", detail: { chapterId: "c1", chapter: "Ch 1: Crops", subject: "Science", mode: "self", pages: [10, 11] }, started_at: at(2), active_seconds: 900 },
  { module: "chat", detail: {}, started_at: at(3), active_seconds: 480 },
  { module: "watch", detail: {}, started_at: at(20), active_seconds: 999 }, // outside 7 days
];
const messages: MessageRow[] = [
  { role: "user", content: "Why is the sky blue?", content_blocks: { topic: "curiosity", concern: null }, created_at: at(3) },
  { role: "user", content: "kids at school bully me", content_blocks: null, created_at: at(1) },
  { role: "user", content: "Irrigation gives water to crops…", content_blocks: { topic: "study", mode: "study" }, created_at: at(2) },
  { role: "assistant", content: "Fantastic!", content_blocks: { assessment: { score: 90 }, study: { chapter: 1, chapter_title: "Crops", page: 10 } }, created_at: at(2) },
  { role: "assistant", content: "Nice try", content_blocks: { assessment: { score: 60 }, study: { chapter: 1, chapter_title: "Crops", page: 11 } }, created_at: at(2) },
];

describe("learning dashboard", () => {
  const s = summarize(usage, messages, { days: 7, timeZone: TZ, dailyGoalMinutes: 60, now: NOW });

  test("adds up time per module and per day, in the family's timezone", () => {
    assert.equal(s.totalMinutes, 58); // 10 + 20 + 5 + 15 + 8 (videos 20 days ago excluded)
    assert.deepEqual(s.modules.map((m) => [m.module, m.minutes]), [["study", 40], ["home", 10], ["chat", 8]]);
    assert.equal(s.daily.length, 7);
    assert.equal(s.daily.at(-1)?.minutes, 35);
    assert.equal(s.activeDays, 3);
  });

  test("study time leaves out water breaks", () => {
    assert.equal(s.studyMinutes, 35);
    assert.equal(s.todayStudyMinutes, 20);
  });

  test("sorts questions by topic and counts concerns", () => {
    assert.equal(s.questions.total, 3);
    assert.equal(s.questions.topics.curiosity, 1);
    assert.equal(s.questions.topics.study, 1);
    assert.equal(s.questions.topics.feelings, 1);
    assert.equal(s.questions.concerns, 1);
  });

  test("tracks chapters: pages, time, how they studied, and understanding", () => {
    assert.equal(s.chapters.length, 1);
    const c = s.chapters[0];
    assert.equal(c.pages, 3); // 9, 10, 11
    assert.equal(c.minutes, 35);
    assert.deepEqual(c.modes.sort(), ["explain", "self"]);
    assert.equal(c.understanding, 75);
    assert.equal(s.understanding, 75);
  });

  test("explains it in plain words", () => {
    const lines = insights(s, "Saiish", 7);
    assert.match(lines[0], /^Saiish used the app for 58 min in the last 7 days, on 3 of 7 days, mostly study/);
    assert.ok(lines.some((l) => /Understanding is on track \(average 75%\)/.test(l)));
    assert.ok(lines.some((l) => /⚠ 1 message may need your attention/.test(l)));
    assert.deepEqual(insights(summarize([], [], { days: 1, timeZone: TZ, dailyGoalMinutes: 60, now: NOW }), "Saiish", 1), ["Saiish hasn't used the app today."]);
  });

  test("dates and durations", () => {
    assert.equal(dayKey("2026-11-27T20:00:00Z", TZ), "2026-11-28"); // 1:30 am IST next day
    assert.equal(lastDays(3, TZ, NOW).join(","), "2026-11-26,2026-11-27,2026-11-28");
    assert.equal(formatMinutes(45), "45 min");
    assert.equal(formatMinutes(135), "2 h 15 min");
  });
});

describe("water, breaks and exercise", () => {
  const withHealth = summarize(
    [
      ...usage,
      { module: "move", detail: { mode: "exercise" }, started_at: at(0), active_seconds: 240 },
      { module: "move", detail: { mode: "idle" }, started_at: at(0), active_seconds: 60 },
      { module: "move", detail: { mode: "exercise" }, started_at: at(1), active_seconds: 180 },
    ],
    messages,
    {
      days: 7,
      timeZone: TZ,
      dailyGoalMinutes: 60,
      now: NOW,
      wellbeing: [
        { day: "2026-11-28", water_glasses: 5, water_breaks: 2, exercise_routines: 1 },
        { day: "2026-11-27", water_glasses: 2, water_breaks: 0, exercise_routines: 0 },
      ],
    },
  );

  test("counts water per day, breaks, exercise minutes and finished routines", () => {
    const w = withHealth.wellbeing;
    assert.equal(w.todayGlasses, 5);
    assert.equal(w.averageGlasses, 3.5);
    assert.equal(w.waterBreaks, 2);
    assert.equal(w.exerciseMinutes, 7); // 4 + 3, idle time not counted
    assert.equal(w.routines, 1);
    assert.deepEqual(w.daily.at(-1), { day: "2026-11-28", glasses: 5, breaks: 2, routines: 1, exerciseMinutes: 4 });
  });

  test("mentions it in the summary", () => {
    assert.ok(insights(withHealth, "Saiish", 7).some((l) => l === "Saiish took 2 water breaks, drank about 3.5 glasses of water a day (could drink more), exercised for 7 min and finished 1 full Move routine."));
  });
});

describe("quizzes on the dashboard", () => {
  const s = summarize(usage, messages, {
    days: 7,
    timeZone: TZ,
    dailyGoalMinutes: 60,
    now: NOW,
    quizzes: [
      { chapter_id: "c1", title: "Ch 1: Crops", percentage: 60, submitted_at: at(2) },
      { chapter_id: "c1", title: "Ch 1: Crops", percentage: 90, submitted_at: at(1) },
      { chapter_id: "c9", title: "Ch 9: Soil", percentage: 40, submitted_at: at(0) },
    ],
  });
  test("shows the latest score per chapter and the average", () => {
    assert.deepEqual(s.quizzes, { taken: 3, average: 63 });
    const crops = s.chapters.find((c) => c.key === "c1")!;
    assert.equal(crops.quiz, 90);
    assert.equal(crops.quizzes, 2);
    assert.equal(s.chapters.find((c) => c.chapter === "Ch 9: Soil")?.quiz, 40, "a quizzed chapter appears even if not studied");
    assert.ok(insights(s, "Saiish", 7).some((l) => l === "Saiish took 3 quizzes with an average score of 63%."));
  });
});

describe("subjects studied and hobbies", () => {
  const extra: UsageRow[] = [
    ...usage,
    { module: "study", detail: { chapterId: "m1", chapter: "Ch 2: Fractions", subject: "Mathematics", mode: "explain", pages: [3] }, started_at: at(1), active_seconds: 600 },
    { module: "draw", detail: {}, started_at: at(0), active_seconds: 900 },
    { module: "game", detail: {}, started_at: at(1), active_seconds: 1200 },
    { module: "move", detail: { mode: "exercise" }, started_at: at(1), active_seconds: 300 },
  ];
  const s = summarize(extra, messages, { days: 7, timeZone: TZ, dailyGoalMinutes: 60, now: NOW, quizzes: [{ chapter_id: "m1", title: "Fractions quiz", percentage: 80, submitted_at: at(1), subject: "Mathematics" }] });

  test("time per subject (breaks excluded), with chapters and quizzes", () => {
    assert.deepEqual(s.subjects, [
      { name: "Science", minutes: 35, chapters: 1, quizzes: 0 },
      { name: "Mathematics", minutes: 10, chapters: 1, quizzes: 1 },
    ]);
  });

  test("hobby time: drawing, Move, videos and games", () => {
    assert.equal(s.hobbies.minutes, 40);
    assert.deepEqual(s.hobbies.items.filter((h) => h.minutes).map((h) => [h.module, h.minutes]), [["draw", 15], ["move", 5], ["game", 20]]);
  });
});

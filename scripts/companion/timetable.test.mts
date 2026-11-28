// Timetable logic for activities that cross midnight (e.g. Sleep 22:00–07:00).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { blockRange, currentBlock, isDone, isOvernight, nextBlock, previousDay } from "../../src/features/companion/timetable";
import { timetableBlockSchema } from "../../src/features/children/schema";

const sleep = { id: "sleep", start_time: "22:00:00", end_time: "07:00:00" };
const school = { id: "school", start_time: "08:00:00", end_time: "14:00:00" };
const play = { id: "play", start_time: "17:00:00", end_time: "18:00:00" };

describe("overnight activities", () => {
  test("an end before the start means the next day", () => {
    assert.equal(isOvernight(sleep), true);
    assert.equal(isOvernight(school), false);
    assert.equal(blockRange(sleep), "22:00–07:00 (next day)");
    assert.equal(blockRange(school), "08:00–14:00");
  });

  test("knows what is happening now, including last night's sleep at 6 am", () => {
    assert.equal(currentBlock([school, play, sleep], [sleep], "06:15")?.id, "sleep");
    assert.equal(currentBlock([school, play, sleep], [sleep], "07:30"), null);
    assert.equal(currentBlock([school, play, sleep], [sleep], "09:00")?.id, "school");
    assert.equal(currentBlock([school, play, sleep], [sleep], "23:10")?.id, "sleep");
  });

  test("next and done", () => {
    assert.equal(nextBlock([sleep, play, school], "15:00")?.id, "play");
    assert.equal(nextBlock([sleep, play, school], "21:00")?.id, "sleep");
    assert.equal(isDone(school, "15:00"), true);
    assert.equal(isDone(sleep, "23:30"), false);
    assert.equal(previousDay(1), 7);
    assert.equal(previousDay(4), 3);
  });

  test("the parent form accepts overnight blocks but not zero-length ones", () => {
    const block = { title: "Sleep", activityType: "sleep", days: [1, 2], startTime: "22:00", endTime: "07:00" };
    assert.equal(timetableBlockSchema.safeParse(block).success, true);
    const same = timetableBlockSchema.safeParse({ ...block, endTime: "22:00" });
    assert.equal(same.success, false);
    assert.match(same.error!.issues[0].message, /can't be the same time/);
  });
});

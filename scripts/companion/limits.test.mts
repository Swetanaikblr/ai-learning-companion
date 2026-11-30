import assert from "node:assert/strict";
import { test } from "node:test";
import { formatTime, inQuietHours, lockState, minutesOf, nowMinutes } from "../../src/features/kids/limits";

test("quiet hours, including ones that run past midnight", () => {
  assert.equal(minutesOf("21:30:00"), 1290);
  assert.ok(inQuietHours(minutesOf("22:00")!, "21:00", "07:00"));
  assert.ok(inQuietHours(minutesOf("06:59")!, "21:00", "07:00"));
  assert.ok(!inQuietHours(minutesOf("07:00")!, "21:00", "07:00"));
  assert.ok(!inQuietHours(minutesOf("15:00")!, "21:00", "07:00"));
  assert.ok(inQuietHours(minutesOf("13:30")!, "13:00", "14:00"));
  assert.ok(!inQuietHours(600, null, "07:00"), "not set: never quiet");
  assert.equal(formatTime("07:00:00"), "7:00 am");
  assert.equal(formatTime("21:30"), "9:30 pm");
});

test("the family's timezone decides the time", () => {
  assert.equal(nowMinutes(new Date("2026-11-30T16:00:00Z"), "Asia/Kolkata"), 21 * 60 + 30);
});

test("screen time limit", () => {
  assert.deepEqual(lockState({ nowMin: 600, quietStart: null, quietEnd: null, limitMinutes: 60, usedMinutes: 59 }), { locked: false });
  assert.equal(lockState({ nowMin: 600, quietStart: null, quietEnd: null, limitMinutes: 60, usedMinutes: 60 }).locked, true);
  assert.deepEqual(lockState({ nowMin: 600, quietStart: null, quietEnd: null, limitMinutes: null, usedMinutes: 900 }), { locked: false }, "no limit");
  const quiet = lockState({ nowMin: 1300, quietStart: "21:00", quietEnd: "07:00", limitMinutes: 60, usedMinutes: 0 });
  assert.equal(quiet.locked && quiet.reason, "quiet");
});

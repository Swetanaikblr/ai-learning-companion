import assert from "node:assert/strict";
import { test } from "node:test";
import { addPlay, allowanceOf, normalise } from "../../src/features/game/allowance";
import { KID_APP_KEYS, visibleApps } from "../../src/features/kids/apps";

const limits = { minutes: 30, lockMinutes: 180 };
const at = (min: number) => new Date(Date.UTC(2026, 10, 29, 10, 0) + min * 60_000);

test("play time adds up and locks at the limit for the lock period", () => {
  let s = normalise(null, at(0), limits);
  for (let m = 0; m < 29; m++) s = addPlay(s, 60, at(m), limits);
  assert.equal(allowanceOf(s, at(29), limits).remainingSeconds, 60);
  s = addPlay(s, 60, at(29), limits);
  const locked = allowanceOf(s, at(30), limits);
  assert.equal(locked.locked, true);
  assert.equal(locked.lockedUntil, at(29 + 180).toISOString());
  // Still locked after 2 hours, open again after 3.
  assert.equal(allowanceOf(normalise(s, at(150), limits), at(150), limits).locked, true);
  const later = normalise(s, at(210), limits);
  assert.deepEqual(allowanceOf(later, at(210), limits), { locked: false, lockedUntil: null, remainingSeconds: 1800 });
});

test("the browser can't claim more time than really passed", () => {
  let s = normalise(null, at(0), limits);
  s = addPlay(s, 60, at(0), limits);
  s = addPlay(s, 60, at(0.1), limits); // 6 seconds later
  assert.ok(s.played_seconds <= 60 + 12, `credited ${s.played_seconds}`);
  assert.equal(addPlay(s, 9999, at(5), limits).played_seconds - s.played_seconds, 60, "at most a minute per heartbeat");
});

test("a long rest starts a fresh allowance", () => {
  let s = normalise(null, at(0), limits);
  for (let m = 0; m < 10; m++) s = addPlay(s, 60, at(m), limits);
  assert.equal(allowanceOf(normalise(s, at(100), limits), at(100), limits).remainingSeconds, 1200, "short break: same allowance");
  assert.equal(allowanceOf(normalise(s, at(200), limits), at(200), limits).remainingSeconds, 1800, "rest as long as the lock: fresh");
});

test("switched-off apps are hidden", () => {
  assert.ok(KID_APP_KEYS.includes("game"));
  assert.deepEqual(visibleApps(["watch", "game"]).map((a) => a.key).includes("watch"), false);
  assert.equal(visibleApps(null).length, KID_APP_KEYS.length);
});

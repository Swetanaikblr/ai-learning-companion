import assert from "node:assert/strict";
import { test } from "node:test";
import { formatAway, formatDuration, parentSection, personStats, sessionize } from "../../src/features/analytics/stats";

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 1, h, m)).toISOString();
const row = (startH: number, startM: number, mins: number) => ({ started_at: at(startH, startM), last_seen_at: at(startH, startM + mins), active_seconds: mins * 60 });

test("parent pages map to sections", () => {
  assert.equal(parentSection("/dashboard"), "family");
  assert.equal(parentSection("/children/new"), "add_child");
  assert.equal(parentSection("/children/abc"), "child_profile");
  assert.equal(parentSection("/children/abc/tests/xyz"), "tests");
  assert.equal(parentSection("/materials"), "materials");
  assert.equal(parentSection("/children/abc/progress"), "progress");
  assert.equal(parentSection("/help"), "help");
  assert.equal(parentSection("/weird"), "other");
});

test("visits close together form one session; a long break starts a new one", () => {
  const rows = [row(8, 0, 10), row(8, 15, 10), row(12, 0, 20), row(20, 0, 5)];
  const s = sessionize(rows);
  assert.equal(s.length, 3);
  assert.equal(s[0].seconds, 20 * 60);
});

test("time away, session length and coming back", () => {
  const rows = [row(8, 0, 10), row(8, 15, 10), row(12, 0, 20), row(20, 0, 5)];
  const st = personStats(rows, (iso) => iso.slice(0, 10));
  assert.equal(st.minutes, 45);
  assert.equal(st.sessions, 3);
  assert.equal(st.avgSessionMinutes, 15);
  // breaks: 8:25 -> 12:00 (3.6 h) and 12:20 -> 20:00 (7.7 h)
  assert.equal(st.avgAwayHours, 5.6);
  assert.equal(st.backWithin24h, 100);
  assert.equal(st.activeDays, 1);
  const none = personStats([], (iso) => iso);
  assert.deepEqual([none.sessions, none.avgAwayHours, none.lastSeen], [0, null, null]);
});

test("formatting", () => {
  assert.equal(formatDuration(45), "45 min");
  assert.equal(formatDuration(125), "2 h 5 min");
  assert.equal(formatAway(0.25), "15 min");
  assert.equal(formatAway(5.6), "5.6 h");
  assert.equal(formatAway(72), "3 days");
});

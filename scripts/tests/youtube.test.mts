import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeEntities, formatDuration, isoDurationSeconds, looksLikeLink, searchQuery, youtubeIdFrom } from "../../src/features/videos/youtube";

test("YouTube links of every shape give the video id", () => {
  for (const link of [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s&list=PL123",
    "youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?si=abc",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://www.youtube.com/embed/dQw4w9WgXcQ",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    "https://www.youtube.com/live/dQw4w9WgXcQ",
    "dQw4w9WgXcQ",
  ]) assert.equal(youtubeIdFrom(link), "dQw4w9WgXcQ", link);
});

test("other text is not a video", () => {
  for (const text of ["photosynthesis for kids", "https://vimeo.com/123456", "https://www.youtube.com/@channel", "https://youtube.com/watch?v=short", "https://evil.com/watch?v=dQw4w9WgXcQ"]) assert.equal(youtubeIdFrom(text), null, text);
  assert.ok(looksLikeLink("https://youtu.be/x"));
  assert.ok(looksLikeLink("youtube.com/watch?v=x"));
  assert.ok(!looksLikeLink("crop production class 8"));
});

test("durations and titles", () => {
  assert.equal(isoDurationSeconds("PT4M13S"), 253);
  assert.equal(isoDurationSeconds("PT1H2M"), 3720);
  assert.equal(isoDurationSeconds("P0D"), 0);
  assert.equal(isoDurationSeconds("junk"), null);
  assert.equal(formatDuration(253), "4:13");
  assert.equal(formatDuration(3725), "1:02:05");
  assert.equal(decodeEntities("Crops &amp; Soil: Farmer&#39;s &quot;Guide&quot;"), `Crops & Soil: Farmer's "Guide"`);
});

test("short topics are aimed at the child's class", () => {
  assert.equal(searchQuery("physics", 6), "physics for class 6 students");
  assert.equal(searchQuery("  magnets  ", null), "magnets for kids");
  assert.equal(searchQuery("photosynthesis for kids", 6), "photosynthesis for kids");
  assert.equal(searchQuery("fractions class 5", 6), "fractions class 5");
  assert.equal(searchQuery("NCERT chapter 4 science", 6), "NCERT chapter 4 science");
});

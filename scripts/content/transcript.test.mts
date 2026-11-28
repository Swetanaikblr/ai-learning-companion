// Unit tests for video transcript parsing (subtitles and copied transcripts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cuesToPages, formatTimestamp, looksLikeTimestampedTranscript, parseSubtitles, parseTimestampedTranscript, videoLinkAt } from "../../src/features/content/ingestion/transcript";

describe("video transcripts", () => {
  test("reads WebVTT: drops headers, markup and sound labels, merges rolling captions", () => {
    const cues = parseSubtitles(`WEBVTT
Kind: captions

NOTE made by hand

1
00:00:01.000 --> 00:00:04.000
<v Teacher>Friction is a force</v> [Music]

00:00:04.000 --> 00:00:07.500
Friction is a force that opposes motion.

00:01:05.000 --> 00:01:09.000
It acts between surfaces in contact.`);
    assert.deepEqual(cues.map((c) => [c.start, c.text]), [
      [1, "Friction is a force"],
      [4, "that opposes motion."],
      [65, "It acts between surfaces in contact."],
    ]);
  });

  test("reads SRT with comma milliseconds", () => {
    const cues = parseSubtitles("1\n00:00:02,500 --> 00:00:05,000\nHello class!\n\n2\n00:01:01,000 --> 00:01:03,000\nToday: sound.\n");
    assert.deepEqual(cues.map((c) => [c.start, c.end, c.text]), [[2.5, 5, "Hello class!"], [61, 63, "Today: sound."]]);
  });

  test("reads transcripts copied from a video page", () => {
    const raw = "0:00\nWelcome to the lesson.\n0:12\nSound is produced by vibration.\n1:05\nLet us try an activity.\n1:30 Strike a bell gently.\n2:10\nFeel it vibrate.";
    assert.equal(looksLikeTimestampedTranscript(raw), true);
    assert.equal(looksLikeTimestampedTranscript("Chapter 1\nPlants make food.\nThey need sunlight at 10:30 am."), false);
    const cues = parseTimestampedTranscript(raw);
    assert.deepEqual(cues.map((c) => [c.start, c.text]), [
      [0, "Welcome to the lesson."],
      [12, "Sound is produced by vibration."],
      [65, "Let us try an activity."],
      [90, "Strike a bell gently."],
      [130, "Feel it vibrate."],
    ]);
  });

  test("groups cues into ~1-minute segments that remember their start time", () => {
    const cues = Array.from({ length: 12 }, (_, i) => ({ start: i * 15, end: i * 15 + 14, text: `Sentence ${i}.` }));
    const pages = cuesToPages(cues);
    assert.deepEqual(pages.map((p) => [p.number, p.startSeconds]), [[1, 0], [2, 60], [3, 120]]);
    assert.match(pages[0].text, /^Sentence 0\. Sentence 1\. Sentence 2\. Sentence 3\.$/);
  });

  test("formats times and builds links that open at a moment", () => {
    assert.equal(formatTimestamp(83), "1:23");
    assert.equal(formatTimestamp(3723), "1:02:03");
    assert.equal(videoLinkAt("https://youtu.be/abc", 90), "https://youtu.be/abc?t=90s");
    assert.equal(videoLinkAt("https://vimeo.com/123", 30), "https://vimeo.com/123#t=30s");
    assert.equal(videoLinkAt("https://diksha.gov.in/play/content/x", 30), "https://diksha.gov.in/play/content/x");
    assert.equal(videoLinkAt("https://youtu.be/abc", 0), "https://youtu.be/abc");
  });
});

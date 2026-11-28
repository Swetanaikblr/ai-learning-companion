// Unit tests for the AI tutor's prompt, excerpt and citation helpers.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  ageFromBirthDate,
  buildBookExcerpts,
  buildQuestionTurn,
  buildSystemPrompt,
  citedSourceNumbers,
  conversationTitle,
  rankLinkedVideos,
  retrievalQuery,
  toModelHistory,
  type BookExcerpt,
  type LinkedVideo,
} from "../../src/features/tutor/prompt";
import { isRedirectLink, parseStartTime, startFromUrl } from "../../src/features/content/video-links";

const excerpt = (over: Partial<BookExcerpt> = {}): BookExcerpt => ({
  chunk_id: "c1",
  subject_name: "Science",
  chapter_number: 2,
  chapter_title: "Components of Food",
  topic_number: 4,
  topic_title: "Deficiency Diseases",
  page_start: 14,
  page_end: 15,
  content: "Lack of vitamin C causes scurvy.",
  ...over,
});

describe("system prompt", () => {
  test("uses the child's profile: name, class, tone, language and interests", () => {
    const prompt = buildSystemPrompt({ name: "Asha", grade: 6, board: "CBSE", age: 11, tone: "playful", language: "hi", interests: ["cricket"] });
    assert.match(prompt, /Asha, a Class 6 CBSE student aged about 11/);
    assert.match(prompt, /playful/);
    assert.match(prompt, /Hindi/);
    assert.match(prompt, /cricket/);
    assert.match(prompt, /Childline at 1098/);
  });

  test("falls back to safe defaults for unknown settings", () => {
    const prompt = buildSystemPrompt({ name: "Ravi", grade: 8, board: "CBSE", tone: "weird", language: "xx" });
    assert.match(prompt, /warm and encouraging/);
    assert.match(prompt, /Reply in English/);
    assert.doesNotMatch(prompt, /They love/);
  });
});

describe("book excerpts", () => {
  test("numbers excerpts and labels chapter, topic and pages", () => {
    const { text, sources } = buildBookExcerpts([excerpt(), excerpt({ chunk_id: "c2", topic_title: null, page_end: 14 })]);
    assert.match(text, /<excerpt n="1" kind="textbook" from="Science · Chapter 2: Components of Food · 2.4 Deficiency Diseases · pp. 14–15">/);
    assert.deepEqual(sources.map((s) => [s.n, s.topic, s.pages]), [[1, "2.4 Deficiency Diseases", "pp. 14–15"], [2, null, "p. 14"]]);
  });

  test("videos and notes are labelled, and videos link to the right moment", () => {
    const { text, sources } = buildBookExcerpts([
      excerpt({ chunk_id: "v1", document_type: "video", document_title: "Friction explained", media_url: "https://www.youtube.com/watch?v=abc123", start_seconds: 83, page_start: null, page_end: null }),
      excerpt({ chunk_id: "n1", document_type: "notes", document_title: "Teacher notes" }),
    ]);
    assert.match(text, /<excerpt n="1" kind="video" from="Video: Friction explained \(from 1:23\) · Science · Chapter 2/);
    assert.match(text, /<excerpt n="2" kind="notes" from="Notes: Teacher notes · Science/);
    assert.equal(sources[0].kind, "video");
    assert.equal(sources[0].url, "https://www.youtube.com/watch?v=abc123&t=83s");
    assert.equal(sources[0].at, "1:23");
    assert.equal(sources[0].pages, null);
    assert.equal(sources[1].kind, "notes");
  });

  test("says clearly when nothing was found", () => {
    const { text, sources } = buildBookExcerpts([]);
    assert.match(text, /No matching pages/);
    assert.equal(sources.length, 0);
  });

  test("escapes attribute text so a title cannot break the markup", () => {
    const { text } = buildBookExcerpts([excerpt({ chapter_title: 'Air "and" <Water>' })]);
    assert.match(text, /Air &quot;and&quot; &lt;Water>/);
  });

  test("puts the question after the excerpts", () => {
    assert.match(buildQuestionTurn("<book_excerpts/>", "What is scurvy?"), /<book_excerpts\/>\n\n<question>\nWhat is scurvy\?\n<\/question>/);
  });
});

describe("citations", () => {
  test("keeps real source numbers once, in order of use", () => {
    assert.deepEqual(citedSourceNumbers("Scurvy [2]. Vitamin C [1][2]. Not real [7]. Year [2024].", 3), [2, 1]);
  });
});

describe("conversation helpers", () => {
  test("short follow-ups are searched together with the previous question", () => {
    assert.equal(retrievalQuery("why?", "What causes scurvy"), "What causes scurvy why?");
    assert.equal(retrievalQuery("What are the main components of food", "earlier"), "What are the main components of food");
  });

  test("history alternates roles and starts with the child", () => {
    const history = toModelHistory([
      { role: "assistant", content: "hello" },
      { role: "user", content: "q1" },
      { role: "user", content: "q1 again" },
      { role: "assistant", content: "a1" },
      { role: "system", content: "ignored" },
    ]);
    assert.deepEqual(history, [
      { role: "user", content: "q1\n\nq1 again" },
      { role: "assistant", content: "a1" },
    ]);
  });

  test("titles are short and ages are sensible", () => {
    assert.equal(conversationTitle("  What   is a balanced diet?  "), "What is a balanced diet?");
    assert.ok(conversationTitle("x".repeat(100)).length <= 58);
    assert.equal(ageFromBirthDate("2015-06-01", new Date("2026-11-28")), 11);
    assert.equal(ageFromBirthDate("2015-12-01", new Date("2026-11-28")), 10);
    assert.equal(ageFromBirthDate("nonsense"), null);
  });
});

describe("linked videos", () => {
  const video = (over: Partial<LinkedVideo & { chapter_id: string; topic_id: string | null }> = {}) => ({
    id: "v1",
    title: "Friction explained",
    url: "https://www.youtube.com/watch?v=abc123xyz",
    start_seconds: null,
    subject_name: "Science",
    chapter_number: 12,
    chapter_title: "Friction",
    topic_number: null,
    topic_title: null,
    chapter_id: "ch12",
    topic_id: null,
    ...over,
  });

  test("ranks topic videos first, keeps only the excerpts' chapters and topics", () => {
    const ranked = rankLinkedVideos(
      [
        video({ id: "chapter" }),
        video({ id: "topic", topic_id: "t2", topic_number: 2, topic_title: "Factors" }),
        video({ id: "other-topic", topic_id: "t9" }),
        video({ id: "other-chapter", chapter_id: "ch13" }),
      ],
      [{ chapter_id: "ch12", topic_id: "t2" }],
    );
    assert.deepEqual(ranked.map((v) => v.id), ["topic", "chapter"]);
  });

  test("are numbered after the excerpts, listed for the model and not duplicated", () => {
    const { text, sources } = buildBookExcerpts(
      [excerpt(), excerpt({ chunk_id: "t1", document_type: "video", document_title: "Same video", media_url: "https://www.youtube.com/watch?v=abc123xyz", start_seconds: 30 })],
      [video({ start_seconds: 80 }), video({ id: "v2", title: "Rolling friction", url: "https://youtu.be/zzz999" })],
    );
    assert.deepEqual(sources.map((s) => [s.n, s.kind, s.chunkId]), [[1, "book", "c1"], [2, "video", "t1"], [3, "video", "video:v2"]]);
    assert.match(text, /<recommended_videos[^>]*>\n<video n="3" title="Rolling friction" about="Chapter 12: Friction" \/>/);
    assert.equal(sources[2].url, "https://youtu.be/zzz999");
  });
});

describe("video start times", () => {
  test("parses typed start times and times already in links", () => {
    assert.equal(parseStartTime(""), null);
    assert.equal(parseStartTime("1:20"), 80);
    assert.equal(parseStartTime("01:02:03"), 3723);
    assert.equal(parseStartTime("95"), 95);
    assert.equal(parseStartTime("1:75"), undefined);
    assert.equal(startFromUrl("https://www.youtube.com/watch?v=abc&t=80s"), 80);
    assert.equal(startFromUrl("https://youtu.be/abc?t=1m20s"), 80);
    assert.equal(startFromUrl("https://vimeo.com/1#t=30s"), 30);
    assert.equal(startFromUrl("https://www.youtube.com/watch?v=abc"), null);
  });
});

describe("video link checks", () => {
  test("refuses search-result and social redirects, accepts real video links", () => {
    assert.equal(isRedirectLink("https://www.google.com/goto?url=CAESYwHE&gsessionid=x"), true);
    assert.equal(isRedirectLink("https://www.google.co.in/url?sa=t&url=https://youtu.be/abc"), true);
    assert.equal(isRedirectLink("https://l.facebook.com/l.php?u=https%3A%2F%2Fyoutu.be%2Fabc"), true);
    assert.equal(isRedirectLink("https://www.youtube.com/watch?v=abc123"), false);
    assert.equal(isRedirectLink("https://diksha.gov.in/play/content/do_123"), false);
    assert.equal(isRedirectLink("https://www.google.com/search?q=friction"), false);
  });
});

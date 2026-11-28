// Pure helpers for chapter study sessions.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildStudyPages, parseAssessment, readingCoverage, studyChoice, type ChapterChunk } from "../../src/features/study/pages";

const chunk = (i: number, page: number | null, content: string, doc = "book", topic: string | null = "Irrigation"): ChapterChunk => ({
  document_id: doc, chunk_index: i, page_start: page, page_end: page, topic_number: topic ? 6 : null, topic_title: topic, chapter_number: 1, content,
});

describe("study pages", () => {
  test("stitches chunks into pages, removing the repeated overlap", () => {
    const a = "Water is needed for crops to grow. Farmers use wells, canals and rivers to bring water to the fields in dry months.";
    const b = "to bring water to the fields in dry months. Modern methods like sprinklers and drip irrigation save a lot of water for farmers.";
    const pages = buildStudyPages([chunk(0, 9, a), chunk(1, 9, b), chunk(2, 10, "Page ten text ".repeat(30))], 50);
    assert.equal(pages.length, 2);
    assert.equal(pages[0].page, 9);
    assert.equal(pages[0].text.match(/dry months/g)?.length, 1, "overlap removed");
    assert.match(pages[0].text, /drip irrigation/);
    assert.deepEqual(pages[0].topics, ["1.6 Irrigation"]);
  });

  test("uses the main textbook, not video transcripts or tiny notes", () => {
    const pages = buildStudyPages([chunk(0, null, "video words", "video"), chunk(0, 3, "short note", "notes"), chunk(0, 4, "Book text ".repeat(50), "book")], 50);
    assert.deepEqual(pages.map((p) => p.page), [4]);
  });

  test("joins very short pages to the next", () => {
    const pages = buildStudyPages([chunk(0, 1, "Chapter 1 Crop Production"), chunk(1, 2, "Long text ".repeat(40))], 250);
    assert.equal(pages.length, 1);
    assert.match(pages[0].text, /^Chapter 1 Crop Production\n\nLong text/);
  });
});

describe("reading and understanding", () => {
  test("measures how much of a page was read aloud", () => {
    const page = "Plants make their food using sunlight water and carbon dioxide";
    assert.equal(readingCoverage(page, page), 1);
    assert.ok(readingCoverage(page, "plants make their food using sunlight") > 0.4);
    assert.ok(readingCoverage(page, "hello") < 0.1);
  });

  test("parses the model's assessment, even with extra text", () => {
    const a = parseAssessment('Here you go:\n```json\n{"score": 92, "verdict": "excellent", "feedback": "Wow, perfect!", "missed": []}\n```');
    assert.deepEqual(a, { score: 92, verdict: "excellent", feedback: "Wow, perfect!", missed: [] });
    assert.equal(parseAssessment('{"score": 50, "feedback": "Nice try"}')?.verdict, "partial");
    assert.equal(parseAssessment("no json here"), null);
  });

  test("understands the child's choice", () => {
    assert.equal(studyChoice("Please explain it step by step"), "explain");
    assert.equal(studyChoice("read it aloud"), "read");
    assert.equal(studyChoice("I'll read it myself"), "self");
    assert.equal(studyChoice("let me read"), "self");
    assert.equal(studyChoice("banana"), null);
  });
});

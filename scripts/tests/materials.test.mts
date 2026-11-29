import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkText, kindLabel, searchTerms } from "../../src/features/materials/text";

test("text is split into chunks at paragraph and sentence boundaries", () => {
  const text = Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1}. ${"Plants make food by photosynthesis. ".repeat(4)}`).join("\n\n");
  const chunks = chunkText(text, 500);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.length <= 500), "no chunk is too long");
  assert.equal(chunks.join(" ").replace(/\s+/g, " ").length, text.replace(/\s+/g, " ").trim().length, "nothing lost");
  const long = "word ".repeat(2000);
  assert.ok(chunkText(long, 1000).every((c) => c.length <= 1000));
  assert.deepEqual(chunkText("  \n\n  "), []);
});

test("search words skip common words and punctuation", () => {
  assert.deepEqual(searchTerms("What is the process of photosynthesis in plants?"), ["process", "photosynthesis", "plants"]);
  assert.deepEqual(searchTerms("Explain Rabi crops, please!"), ["rabi", "crops"]);
});

test("kind labels", () => {
  assert.equal(kindLabel("homework"), "Child's notebook");
  assert.equal(kindLabel("unknown"), "Material");
});

import { parseQa, parseVerdict, quickVerdict } from "../../src/features/materials/practice";

test("question/answer pairs from the AI are checked and tidied", () => {
  const raw = `Here: {"items": [
    {"q": "What are nutrients", "a": "Components of food required for a healthy body.", "from": "notes"},
    {"q": "What are nutrients?", "a": "duplicate", "from": "notes"},
    {"q": "Hi", "a": "too short question"},
    {"q": "Name two sources of protein.", "a": "Pulses and eggs.", "from": "weird"}
  ]}`;
  const items = parseQa(raw);
  assert.equal(items.length, 2);
  assert.deepEqual(items[0], { q: "What are nutrients?", a: "Components of food required for a healthy body.", from: "notes" });
  assert.equal(items[1].from, "notes", "unknown 'from' falls back to notes");
  assert.deepEqual(parseQa("no json"), []);
});

test("quick check: all key words of a short teacher's answer means correct; otherwise ask the AI", () => {
  const expected = "Components of food required for healthy body";
  assert.equal(quickVerdict("they are the components of food that are required for a healthy body", expected), "correct");
  assert.equal(quickVerdict("food components needed to keep the body healthy", expected), null, "different words go to the AI");
  assert.equal(quickVerdict("", expected), "wrong");
  assert.equal(quickVerdict("um", "x"), null);
});

test("verdicts from the AI", () => {
  assert.deepEqual(parseVerdict('{"verdict": "partly", "feedback": "Good start!", "missing": ["healthy body"]}'), { verdict: "partly", feedback: "Good start!", missing: ["healthy body"] });
  assert.equal(parseVerdict('{"verdict": "maybe"}'), null);
});

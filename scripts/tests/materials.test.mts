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

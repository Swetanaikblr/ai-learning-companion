// Unit tests for the pure ingestion steps (text cleanup, structure, chunking).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildChunks } from "../../src/features/content/ingestion/chunk";
import { embeddingBatches } from "../../src/features/content/ingestion/pipeline";
import { canSkipTextlessPages, compressRanges, sniffMatchesMime } from "../../src/features/content/ingestion/extract";
import { detectStructure } from "../../src/features/content/ingestion/structure";
import { cleanPageText, estimateTokens, needsOcr, stripRunningHeaders } from "../../src/features/content/ingestion/text";
import type { ExtractedPage } from "../../src/features/content/ingestion/types";
import { contentStoragePath } from "../../src/features/content/schema";

const page = (number: number, text: string): ExtractedPage => ({ number, text, source: "text" });

describe("text cleanup", () => {
  test("joins hyphenated words, normalises spaces and keeps paragraphs", () => {
    assert.equal(cleanPageText("Photo-\nsynthesis  happens in leaves.\n\n\n\nNext"), "Photosynthesis happens in leaves.\n\nNext");
  });

  test("strips headers and page numbers repeated on every page, but not body text", () => {
    const pages = [1, 2, 3].map((n) => page(n, `Science Class 8\n${n}\nBody text on page ${n} about forces.`));
    const { pages: cleaned } = stripRunningHeaders(pages);
    assert.deepEqual(cleaned.map((p) => p.text), [1, 2, 3].map((n) => `Body text on page ${n} about forces.`));
  });

  test("repairs text from PDFs that fake bold by drawing it several times", () => {
    assert.equal(
      cleanPageText("CCCCChapterhapterhapterhapterhapter 1313131313\nNutrition in PlantsNutrition in PlantsNutrition in PlantsNutrition in Plants1"),
      "Chapter 13\nNutrition in Plants1",
    );
    assert.equal(cleanPageText("2.12.12.12.12.1 DIFFERENT WAYS\nNutrition in Animals 1 11 11 11 11 1"), "2.1 DIFFERENT WAYS\nNutrition in Animals 11");
    assert.equal(cleanPageText("Fig. 1.4\nFig. 1.4\nFig. 1.4\nWhy Do We Respire?????\nGrass-----eating"), "Fig. 1.4\nWhy Do We Respire?\nGrass-eating");
    // Real text is untouched.
    assert.equal(cleanPageText("It weighs 10000 kg. Mississippi... Hmm, 1000 and 2.5"), "It weighs 10000 kg. Mississippi... Hmm, 1000 and 2.5");
  });

  test("allows a couple of blank pages without OCR, but not a scanned book", () => {
    assert.equal(canSkipTextlessPages(1, 236), true);
    assert.equal(canSkipTextlessPages(4, 236), true);
    assert.equal(canSkipTextlessPages(5, 236), false);
    assert.equal(canSkipTextlessPages(1, 10), true);
    assert.equal(canSkipTextlessPages(2, 2), false, "a fully scanned short file still needs OCR");
  });

  test("detects pages that need OCR", () => {
    assert.equal(needsOcr("  12 \n"), true);
    assert.equal(needsOcr("A force is a push or a pull acting on an object at rest."), false);
  });

  test("estimates Hindi as more tokens per character than English", () => {
    assert.ok(estimateTokens("पानी बचाना") > estimateTokens("save water"));
  });
});

describe("structure detection", () => {
  test("reads chapter and topic headings in several styles", () => {
    const { outline } = detectStructure([
      page(1, "CHAPTER 3: FORCE AND PRESSURE\nIntro text.\n3.1 Contact Forces\nText.\n3.2. Non-contact Forces\nText."),
      page(2, "Unit IV\nSound\n4.1 Vibration\nText."),
    ]);
    assert.deepEqual(
      outline.map((c) => [c.number, c.title, c.topics.map((t) => `${t.number} ${t.title}`)]),
      [
        [3, "Force and Pressure", ["1 Contact Forces", "2 Non-contact Forces"]],
        [4, "Sound", ["1 Vibration"]],
      ],
    );
  });

  test("does not mistake numbers in sentences or other chapters' numbering for topics", () => {
    const { outline } = detectStructure([page(1, "Chapter 2\nMotion\n2.5 kg of rice costs more.\n5.1 Somewhere else\n2.1 Speed\nText.")]);
    assert.deepEqual(outline[0].topics.map((t) => t.title), ["Speed"]);
  });

  test("keeps everything under the chosen chapter for chapter uploads and warns about others", () => {
    const { blocks, warnings } = detectStructure([page(1, "Chapter 5\nOther\nText one.\n2.1 Speed\nText two.")], {
      fixedChapter: { number: 2, title: "Motion" },
    });
    assert.ok(blocks.every((b) => b.chapterNumber === 2));
    assert.match(warnings[0], /chapter heading\(s\) \(5\)/);
  });

  test("reads NCERT-style books: contents titles, chapters from section numbers, no cross-references", () => {
    const { outline, blocks, warnings } = detectStructure([
      page(1, "Contents\nC H A P T E R 1\nFOOD: WHERE DOES IT COME FROM? 1\nC H A P T E R 2\nTHE LIVING ORGANISMS AND THEIR SURROUNDINGS 9"),
      page(2, "What did you eat at home today?\n1.1 FOOD VARIETY\nWe eat many foods.\n1.2 PLANT PARTS AND ANIMAL\nPRODUCTS AS FOOD\nSome text."),
      page(3, "As we saw in\nChapter 1 and also keep in mind that plants grow.\nChapter 1. Are they food? It depends.\n2 The Living Organisms and\nWe live in many places.\n2.1 HABITAT\nA habitat is a home."),
    ]);
    assert.deepEqual(
      outline.map((c) => [c.number, c.title, c.topics.map((t) => t.title)]),
      [
        [1, "Food: Where Does It Come From?", ["Food Variety", "Plant Parts and Animal Products As Food"]],
        [2, "The Living Organisms and Their Surroundings", ["Habitat"]],
      ],
    );
    assert.deepEqual(warnings, []);
    // The chapter-1 intro at the top of its page belongs to chapter 1; the cross-references stay in chapter 1's text.
    assert.equal(blocks.find((b) => b.text.startsWith("What did you eat"))?.chapterNumber, 1);
    assert.equal(blocks.find((b) => b.text.includes("keep in mind"))?.chapterNumber, 1);
    assert.equal(blocks.find((b) => b.text.startsWith("We live in many places"))?.chapterNumber, 2);
  });

  test("older NCERT layout: contents page never starts chapters, openers like 'Heat4', cross-references ignored", () => {
    const { outline, blocks } = detectStructure([
      page(1, "CONTENTS\nChapter 1\nNutrition in Plants 1\nChapter 2\nNutrition in Animals 11\nChapter 3\nHeat 24"),
      page(2, "Chapter 17\nForests: Our Lifeline 208\nChapter 18\nWastewater Story 220INDEX"),
      page(3, "Nutrition in Plants1\nIn Class VI you learnt that food is essential.\n1.1 MODE OF NUTRITION IN PLANTS\nPlants make food."),
      page(4, "Nutrition in Animals2\nYou have learnt in\nChapter 1\nThat plants make food.\n2.2 DIGESTION IN HUMANS\nFood is digested."),
      page(5, "Heat4\nIn Chapter 3 you learnt about wool.\n4.1 HOT AND COLD\nSome things are hot."),
      page(6, "Some text about heat.\n3.1 COLD THINGS\nNot a new chapter: chapter numbers only move forward."),
    ]);
    assert.deepEqual(
      outline.map((c) => [c.number, c.title, c.topics.map((t) => t.number)]),
      [
        [1, "Nutrition in Plants", [1]],
        [2, "Nutrition in Animals", [2]],
        [4, "Heat", [1]],
      ],
    );
    assert.equal(blocks.find((b) => b.text.startsWith("In Class VI"))?.chapterNumber, 1);
    assert.equal(blocks.find((b) => b.text.startsWith("You have learnt"))?.chapterNumber, 2);
    assert.equal(blocks.find((b) => b.text.startsWith("Some text about heat"))?.chapterNumber, 4);
  });

  test("a chapter whose first section heads a page, wrapped titles, and captions that are not topics", () => {
    const { outline, blocks } = detectStructure([
      page(1, "Contents\nChapter 12\nFriction 146\nChapter 13\nSound 158\nChapter 14\nLight 174"),
      page(2, "12.1 Force of Friction\nText about friction.\n12.2 Basic Practices of Crop\nProduction\nMore text.\n12.3 Parts of the Cell\nCell Membrane\nThe membrane text."),
      page(3, "Fig. 12.4 (a, b, c) shows different cells.\n12.4 (a, b, c) shows different cells such as these\nSOUNDSOUND\nHow do you know?"),
      page(4, "13.1 Sound is Produced by a\nVibrating Body\nTouch the bell.\n13.2 Where do Sounds\nGo?\nText."),
    ]);
    assert.deepEqual(
      outline.map((c) => [c.number, c.title, c.topics.map((t) => t.title)]),
      [
        [12, "Friction", ["Force of Friction", "Basic Practices of Crop Production", "Parts of the Cell"]],
        [13, "Sound", ["Sound is Produced by a Vibrating Body", "Where do Sounds Go?"]],
      ],
    );
    assert.equal(blocks.find((b) => b.text.startsWith("How do you know"))?.chapterNumber, 13);
    assert.equal(blocks.find((b) => b.text.startsWith("Cell Membrane"))?.topicNumber, 3);
  });

  test("warns when a document has no chapter headings", () => {
    assert.match(detectStructure([page(1, "Just some notes.")]).warnings[0], /No chapter headings/);
  });
});

describe("chunking", () => {
  test("respects the size limit and never crosses a topic", () => {
    const sentences = (n: number, from = 0) =>
      Array.from({ length: n }, (_, i) => `Plant number ${i + from} needs light, water and air to grow well in a garden.`).join(" ");
    const blocks = [
      { text: sentences(60), page: 1, chapterNumber: 1, chapterTitle: "Plants", topicNumber: 1, topicTitle: "Needs", isHeading: false },
      { text: sentences(5, 100), page: 2, chapterNumber: 1, chapterTitle: "Plants", topicNumber: 2, topicTitle: "Parts", isHeading: false },
    ];
    const chunks = buildChunks(blocks, [page(1, ""), page(2, "")], { targetTokens: 120, maxTokens: 160, overlapTokens: 20, minTokens: 30 });
    assert.ok(chunks.length >= 5);
    assert.ok(chunks.every((c) => c.tokenCount <= 160 + 20), "size limit (plus overlap)");
    const topicOf = chunks.map((c) => c.topicNumber);
    assert.deepEqual(topicOf, [...topicOf].sort(), "topics are not interleaved");
    assert.ok(chunks.filter((c) => c.topicNumber === 2).every((c) => c.pageStart === 2 && !c.content.includes("undefined")));
    assert.deepEqual(chunks.map((c) => c.index), chunks.map((_, i) => i));
  });
});

describe("embedding batches", () => {
  test("cap each request by token count as well as by number of inputs", () => {
    const batches = embeddingBatches(Array.from({ length: 30 }, () => ({ tokenCount: 570 })));
    assert.ok(batches.every((b) => b.reduce((n, c) => n + c.tokenCount + 30, 0) <= 8000));
    assert.equal(batches.flat().length, 30);
    assert.equal(embeddingBatches(Array.from({ length: 100 }, () => ({ tokenCount: 10 })))[0].length, 64);
  });
});

describe("upload helpers", () => {
  test("recognises file types by their first bytes", () => {
    assert.equal(sniffMatchesMime(new TextEncoder().encode("%PDF-1.7"), "application/pdf"), true);
    assert.equal(sniffMatchesMime(new TextEncoder().encode("PK\u0003\u0004"), "application/pdf"), false);
    assert.equal(sniffMatchesMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "image/png"), true);
  });

  test("builds safe storage paths", () => {
    assert.equal(
      contentStoragePath("CBSE", 8, "SCI", "v1", "Force & Pressure (Ch 2).PDF"),
      "CBSE/grade-8/sci/v1/force-pressure-ch-2.pdf",
    );
    assert.equal(compressRanges([5, 1, 2, 3, 7, 8]), "1-3, 5, 7-8");
  });
});

// Testing buddy: marks plans, checking the AI's paper, and the printable PDFs.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { TOTAL_MARKS, answerLines, marksPlan, parsePaper } from "../../src/features/tests/paper";
import { pdfSafe, renderAnswerKey, renderQuestionPaper } from "../../src/features/tests/pdf";

const fakeQuestion = (n: number, section: string, type: string, marks: number) => ({
  n, section, type, marks,
  prompt: `Question number ${n} about crops and friction?`,
  ...(type === "mcq" ? { options: ["Wheat", "Paddy", "Maize", "Soyabean"] } : {}),
  model_answer: `Model answer for question ${n}.`,
  rubric: [{ point: "Main idea", marks }],
});
const paperFor = (total: number) => {
  const slots = marksPlan(total);
  return { slots, raw: JSON.stringify({ title: "Unit test", instructions: ["All questions are compulsory."], questions: slots.map((s) => fakeQuestion(s.n, s.section, s.kind === "objective" ? "mcq" : s.kind, s.marks)) }) };
};

describe("marks plan", () => {
  test("always adds up to the total, with objective, short and long sections", () => {
    for (const total of TOTAL_MARKS) {
      const plan = marksPlan(total);
      assert.equal(plan.reduce((n, s) => n + s.marks, 0), total, `total ${total}`);
      assert.ok(plan.filter((s) => s.section === "A").every((s) => s.marks === 1));
      assert.ok(plan.filter((s) => s.section === "B").every((s) => s.marks === 2 || s.marks === 3));
      assert.ok(plan.filter((s) => s.section === "C").every((s) => s.marks === 5));
      assert.deepEqual(plan.map((s) => s.n), plan.map((_, i) => i + 1));
    }
    assert.deepEqual(marksPlan(20).map((s) => s.marks), [1, 1, 1, 1, 2, 3, 3, 3, 5]);
  });

  test("answer space grows with the marks, plus spare lines", () => {
    assert.equal(answerLines("mcq", 1), 1);
    assert.equal(answerLines("short", 2), 6);
    assert.equal(answerLines("short", 3), 8);
    assert.equal(answerLines("long", 5), 13);
  });
});

describe("checking the AI's paper", () => {
  test("accepts a paper that fits the plan", () => {
    const { slots, raw } = paperFor(20);
    const paper = parsePaper(`Here it is:\n${raw}`, slots);
    assert.ok(paper);
    assert.equal(paper.questions.length, 9);
    assert.equal(paper.questions.reduce((n, q) => n + q.marks, 0), 20);
    assert.equal(paper.questions[8].answerLines, 13);
  });

  test("rejects papers with the wrong number of questions or broken MCQs", () => {
    const { slots } = paperFor(20);
    const short = JSON.stringify({ questions: slots.slice(0, 5).map((s) => fakeQuestion(s.n, s.section, "mcq", s.marks)) });
    assert.equal(parsePaper(short, slots), null);
    const badMcq = JSON.parse(paperFor(20).raw);
    badMcq.questions[0].options = ["a", "a", "b", "c"];
    assert.equal(parsePaper(JSON.stringify(badMcq), slots), null);
    assert.equal(parsePaper("not json", slots), null);
  });

  test("uses the plan's marks and fixes a rubric that doesn't add up", () => {
    const { slots } = paperFor(20);
    const data = JSON.parse(paperFor(20).raw);
    data.questions[8].marks = 7;
    data.questions[8].rubric = [{ point: "x", marks: 2 }];
    const paper = parsePaper(JSON.stringify(data), slots)!;
    assert.equal(paper.questions[8].marks, 5);
    assert.deepEqual(paper.questions[8].rubric.map((r) => r.marks), [5]);
  });
});

describe("printable PDFs", () => {
  test("typographic characters are made printable", () => {
    assert.equal(pdfSafe("“Plants’ food” – 5×2 … → ok"), "\"Plants' food\" - 5x2 ... -> ok");
    assert.equal(pdfSafe("पौधे plants"), " plants");
  });

  test("the question paper and answer key render as real PDFs", async () => {
    const { slots, raw } = paperFor(40);
    const paper = parsePaper(raw, slots)!;
    const meta = { title: "A very long title for a Class 8 Science unit test covering crop production and friction", childName: "Saiish", grade: 8, subject: "Science", chapters: ["Ch 1: Crop Production", "Ch 12: Friction"], totalMarks: 40, minutes: 90, instructions: paper.instructions };
    const bytes = await renderQuestionPaper(meta, paper.questions);
    assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-");
    const doc = await PDFDocument.load(bytes);
    assert.ok(doc.getPageCount() >= 3, "40 marks of answer space spans several pages");
    const key = await PDFDocument.load(await renderAnswerKey(meta, paper.questions));
    assert.ok(key.getPageCount() >= 1);
  });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { applyClarification, finalAnswer, isBlank, parseMarks, parseReading, pendingQuestions, unclearContext, type ExamQuestion } from "../../src/features/tests/marking";

const questions: ExamQuestion[] = [
  { position: 1, type: "mcq", prompt: "Which is a rabi crop?", options: ["Paddy", "Maize", "Wheat", "Soyabean"], marks: 1 },
  { position: 2, type: "short", prompt: "What is irrigation?", options: [], marks: 2 },
  { position: 3, type: "long", prompt: "Describe drip irrigation.", options: [], marks: 5 },
];

test("reading: answers matched to questions, unclear words become questions for the child", () => {
  const raw = JSON.stringify({
    answers: [
      { n: 1, text: "(c) Wheat", unclear: [] },
      { n: 2, text: "Giving {{water}} to crops at regular {{intervals}} is irrigation", unclear: [{ word: "water", options: ["water", "wafer"] }, { word: "intervals", options: ["intervals", "internals"] }] },
    ],
  });
  const reading = parseReading("Here you go:\n" + raw, questions)!;
  assert.equal(reading.length, 3);
  assert.equal(reading[2].text, "", "missing answer becomes empty");
  assert.deepEqual(reading[1].unclear.map((u) => u.id), ["2-0", "2-1"]);
  assert.deepEqual(reading[1].unclear[0].options, ["water", "wafer"]);
  assert.equal(reading[1].unclear[0].context, "Giving ____ to crops at regular intervals is …");
  assert.equal(pendingQuestions(reading).length, 2);
});

test("reading: rejects junk, keeps markers beyond the limit as read", () => {
  assert.equal(parseReading("sorry", questions), null);
  assert.equal(parseReading('{"answers": "x"}', questions), null);
  const many = Array.from({ length: 5 }, (_, i) => `{{w${i}}}`).join(" ");
  const reading = parseReading(JSON.stringify({ answers: [{ n: 3, text: many, unclear: [] }] }), questions)!;
  assert.equal(reading[2].unclear.length, 3, "at most 3 per answer");
  assert.equal(finalAnswer(reading[2]), "w0 w1 w2 w3 w4");
});

test("clarifying: the child's word replaces the AI guess", () => {
  const reading = parseReading(JSON.stringify({ answers: [{ n: 2, text: "The {{cat}} sat on the {{nat}}", unclear: [{ word: "cat", options: ["cat", "eat"] }, { word: "nat", options: ["mat", "nat"] }] }] }), questions)!;
  const once = applyClarification(reading, "2-1", "mat")!;
  assert.equal(pendingQuestions(once).length, 1);
  assert.equal(finalAnswer(once[1]), "The cat sat on the mat");
  const twice = applyClarification(once, "2-0", " {eat} ")!;
  assert.equal(finalAnswer(twice[1]), "The eat sat on the mat");
  assert.equal(pendingQuestions(twice).length, 0);
  assert.equal(applyClarification(twice, "9-9", "x"), null);
  assert.equal(applyClarification(twice, "2-0", "   "), null);
});

test("context: long answers are trimmed around the word", () => {
  const text = "one two three four five six seven {{eight}} nine ten eleven twelve thirteen fourteen fifteen";
  assert.equal(unclearContext(text, 0), "… two three four five six seven ____ nine ten eleven twelve thirteen fourteen …");
});

test("marks: clamped, half marks, objective all-or-nothing, every question needed", () => {
  const raw = JSON.stringify({ results: [{ n: 1, marks: 0.6, feedback: "Right!" }, { n: 2, marks: 1.3, feedback: "Good" }, { n: 3, marks: 9, feedback: "Great" }], overall: "Well done." });
  const marked = parseMarks(raw, questions)!;
  assert.deepEqual(marked.results.map((r) => r.marks), [1, 1.5, 5]);
  assert.equal(marked.overall, "Well done.");
  assert.equal(parseMarks(JSON.stringify({ results: [{ n: 1, marks: 1 }] }), questions), null);
  assert.equal(parseMarks(JSON.stringify({ results: [{ n: 1, marks: 0.4 }, { n: 2, marks: 0 }, { n: 3, marks: 0 }] }), questions)!.results[0].marks, 0);
});

test("blank answers", () => {
  assert.ok(isBlank("  - . _ "));
  assert.ok(!isBlank("A"));
});

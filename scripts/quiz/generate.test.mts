// Writing and checking chapter quizzes.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildQuizPrompt, parseQuiz, quizSource, shortAnswerMatches } from "../../src/features/quiz/generate";

const mcq = (prompt: string, answer = 1) => ({ type: "single_choice", prompt, options: ["Wells", "Canals", "Rivers", "Clouds"], answer, explanation: "Because the book says so.", page: 9 });

describe("quiz writing", () => {
  test("keeps valid questions and drops broken or repeated ones", () => {
    const raw = "```json\n" + JSON.stringify({
      questions: [
        mcq("Which is NOT a source of irrigation?", 3),
        mcq("Which is NOT a source of irrigation?", 3), // duplicate
        { type: "single_choice", prompt: "Only three options here?", options: ["a", "b", "c"], answer: 0, explanation: "x x x" }, // invalid
        { type: "single_choice", prompt: "Repeated options question", options: ["a", "a", "b", "c"], answer: 0, explanation: "x x x" }, // invalid
        { type: "true_false", prompt: "Drip irrigation wastes water.", answer: false, explanation: "It saves water.", page: 10 },
        { type: "short_answer", prompt: "What do we call supplying water to crops?", answer: "Irrigation", explanation: "That's irrigation.", page: 9 },
        { type: "essay", prompt: "Write an essay", answer: "x" }, // unknown type
      ],
    }) + "\n```";
    const qs = parseQuiz(raw, 10);
    assert.deepEqual(qs.map((q) => q.type), ["single_choice", "true_false", "short_answer"]);
    assert.equal(parseQuiz("no json", 5).length, 0);
    assert.equal(parseQuiz(JSON.stringify({ questions: [mcq("Question one here"), mcq("Question two here"), mcq("Question three here")] }), 2).length, 2, "never more than asked");
  });

  test("asks for the right mix", () => {
    const prompt = buildQuizPrompt({ name: "Saiish", grade: 8, board: "CBSE" }, 10);
    assert.match(prompt, /exactly 10 questions: 6 multiple-choice .*2 true\/false, and 2 short-answer/);
    assert.match(buildQuizPrompt({ name: "Saiish", grade: 8, board: "CBSE" }, 5), /3 multiple-choice .*1 true\/false, and 1 short-answer/);
  });

  test("writes from the pages the child studied, within a size limit", () => {
    const pages = Array.from({ length: 20 }, (_, i) => ({ page: i + 1, text: "x".repeat(2000), topics: [] }));
    assert.deepEqual(quizSource(pages, [3, 4, 5]).map((p) => p.page), [3, 4, 5]);
    const all = quizSource(pages);
    assert.ok(all.reduce((n, p) => n + p.text.length, 0) <= 14_000);
    assert.ok(all.at(-1)!.page > 10, "spread across the chapter, not just the start");
    assert.deepEqual(quizSource(pages, [7]).length > 1, true, "one studied page is too little, so the chapter is used");
  });

  test("short answers are marked leniently", () => {
    assert.equal(shortAnswerMatches("irrigation", "Irrigation"), true);
    assert.equal(shortAnswerMatches("the Irrigation!", "Irrigation"), true);
    assert.equal(shortAnswerMatches("fertilisers", "Fertiliser"), true);
    assert.equal(shortAnswerMatches("its irrigation i think", "irrigation"), true);
    assert.equal(shortAnswerMatches("harvesting", "irrigation"), false);
    assert.equal(shortAnswerMatches("", "irrigation"), false);
  });
});

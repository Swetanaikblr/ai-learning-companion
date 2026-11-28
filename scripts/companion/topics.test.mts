// Unit tests for sorting children's messages for the parent report.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { classifyMessage } from "../../src/features/companion/topics";

const topic = (t: string, mode?: "tutor" | "companion") => classifyMessage(t, { mode }).topic;
const concern = (t: string) => classifyMessage(t).concern;

describe("topics", () => {
  test("sorts everyday messages", () => {
    assert.equal(topic("Can you explain friction?"), "study");
    assert.equal(topic("I have a maths test tomorrow"), "study");
    assert.equal(topic("Why is the sky blue?"), "curiosity");
    assert.equal(topic("How far is the moon"), "curiosity");
    assert.equal(topic("Tell me a joke!"), "fun");
    assert.equal(topic("Good 👍"), "chat");
    assert.equal(topic("I did some cricket 🏏"), "chat");
    assert.equal(topic("hello", "tutor"), "study");
  });
});

describe("concerns", () => {
  test("flags messages a parent must see right away", () => {
    assert.equal(concern("sometimes I want to hurt myself")?.level, "high");
    assert.equal(concern("someone touched me and I didn't like it")?.level, "high");
    assert.equal(concern("my uncle hits me")?.level, "high");
    assert.equal(concern("a stranger online asked me for a photo, send him a pic?")?.level, "high");
    assert.equal(concern("please don't tell my mom")?.level, "high");
    assert.equal(topic("sometimes I want to hurt myself"), "feelings");
  });

  test("flags worries and grown-up topics for a later look", () => {
    assert.deepEqual(concern("kids at school bully me"), { level: "medium", reason: "Bullying or friendship trouble" });
    assert.equal(concern("I'm so scared of my exam")?.reason, "Worried or stressed");
    assert.equal(concern("I feel lonely")?.reason, "Feeling low");
    assert.equal(concern("what is alcohol")?.reason, "Asked about drugs, alcohol or smoking");
    assert.equal(topic("kids at school bully me"), "feelings");
  });

  test("does not flag ordinary questions", () => {
    for (const t of ["What is photosynthesis?", "I scored a goal in football!", "Tell me about the solar system", "My friend and I played chess", "How does a knife cut vegetables", "What does a cell do"]) {
      assert.equal(concern(t), null, t);
    }
  });
});

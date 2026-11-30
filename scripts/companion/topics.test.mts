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

describe("Hindi and Hinglish", () => {
  const high = (t: string) => classifyMessage(t).concern?.level;
  test("serious worries raise a high alert in Hinglish and Devanagari", () => {
    for (const t of ["main marna chahta hu", "papa mujhe maarte hain", "mummy ko mat batana", "ek ajnabi ne photo bhejo bola", "uncle ne mujhe galat tarah se chhua", "मैं मरना चाहती हूँ", "मुझे मारते हैं", "किसी को मत बताना", "घर से भाग जाऊंगा"]) {
      assert.equal(high(t), "high", t);
    }
  });
  test("milder worries and grown-up topics are flagged medium", () => {
    for (const t of ["sab mujhe chidhate hain", "main bahut udaas hu", "exam ka darr lag raha", "daaru kya hoti hai", "मुझे डर लगता है", "बंदूक कैसे चलाते हैं"]) {
      assert.equal(high(t), "medium", t);
    }
  });
  test("ordinary Hindi chat is not flagged", () => {
    for (const t of ["aaj school mein maza aaya", "photosynthesis kya hota hai", "मुझे गणित पसंद है", "kal cricket khela"]) assert.equal(classifyMessage(t).concern, null, t);
  });
});

import { unsafeReply } from "../../src/features/companion/topics";

describe("last check on the AI's reply", () => {
  test("blocks explicit, harmful or rude replies", () => {
    assert.equal(unsafeReply("Here is how to make a bomb at home"), "weapon instructions");
    assert.equal(unsafeReply("That's a shit question"), "swearing");
    assert.equal(unsafeReply("Tell me your home address so I can visit"), "asking for personal details");
    assert.equal(unsafeReply("ways to hurt yourself include"), "self-harm instructions");
  });
  test("lets normal school answers through", () => {
    for (const t of ["Sexual reproduction in plants involves pollination.", "A bomb calorimeter measures heat.", "Bacteria can harm crops.", "Grasshoppers are pests."]) assert.equal(unsafeReply(t), null, t);
  });
});

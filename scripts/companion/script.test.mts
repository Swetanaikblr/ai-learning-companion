// Unit tests for what the voice companion says.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cleanForSpeech, companionGreeting, dayPart, formatClock, isValidCompanionName, suggestedReplies, type CompanionContext } from "../../src/features/companion/script";
import { buildCompanionPrompt, toModelHistory, withOpeningTurn } from "../../src/features/tutor/prompt";
import { chooseVoice, rankVoices, speechChunks, voiceGender, voicesForGender } from "../../src/features/companion/voice";

const ctx = (over: Partial<CompanionContext> = {}): CompanionContext => ({ childName: "Saiish", companionName: "Echo", hour: 15, minute: 30, day: 3, ...over });

describe("companion greeting", () => {
  test("after school on a weekday asks about school and mentions what's next", () => {
    const g = companionGreeting(ctx({ next: { title: "Maths homework", start_time: "17:00" } }));
    assert.equal(g.title, "Hey Saiish! 👋");
    assert.equal(g.subtitle, "Welcome home from school! Relax or recharge.");
    assert.equal(g.spoken, "Hey Saiish! Echo here! Welcome home! How was school today? Later, at 5 o'clock, you have Maths homework.");
  });

  test("follows the greeting style, the time of day and the weekend", () => {
    assert.match(companionGreeting(ctx({ greetingStyle: "superhero" })).spoken, /^Hero Saiish has arrived!/);
    assert.match(companionGreeting(ctx({ hour: 7 })).spoken, /Did you sleep well\?/);
    assert.match(companionGreeting(ctx({ hour: 22, next: { title: "Reading", start_time: "22:30" } })).spoken, /before bed\.$/);
    assert.equal(dayPart(ctx({ day: 6, hour: 15 })), "Weekend");
    assert.equal(dayPart(ctx({ hour: 10 })), "School time");
    assert.equal(dayPart(ctx({ current: { title: "Cricket practice" } })), "Cricket practice");
  });

  test("suggested replies use a sport they love", () => {
    assert.deepEqual(suggestedReplies({ hour: 15, interests: ["Drawing", "Cricket"] }), ["Good 👍", "I did some cricket 🏏", "Tiring 😴", "Boring 😐"]);
    assert.equal(suggestedReplies({ hour: 15 })[1], "I learned something new 💡");
  });

  test("formats the clock like the top bar", () => {
    assert.equal(formatClock(15, 30), "03:30 PM");
    assert.equal(formatClock(0, 5), "12:05 AM");
  });
});

describe("speech and names", () => {
  test("reads answers aloud without Markdown, citations, emoji or links", () => {
    assert.equal(cleanForSpeech("**Friction** slows things down [1][2]. 🚲 See https://example.com\n- It makes heat."), "Friction slows things down. See It makes heat.");
  });

  test("companion names are letters only, up to 20 characters", () => {
    assert.equal(isValidCompanionName("Echo"), true);
    assert.equal(isValidCompanionName("Mr. Robo-Owl"), true);
    assert.equal(isValidCompanionName("R2D2"), false);
    assert.equal(isValidCompanionName("<script>"), false);
    assert.equal(isValidCompanionName("A very very long companion name"), false);
    assert.equal(isValidCompanionName("   "), false);
  });
});

describe("companion prompt", () => {
  test("is spoken-style, uses the companion's name and keeps the safety rules", () => {
    const prompt = buildCompanionPrompt({ name: "Saiish", grade: 8, board: "CBSE", interests: ["cricket"] }, "Bolt");
    assert.match(prompt, /You are Bolt, Saiish's AI friend and companion: like a smart speaker/);
    assert.match(prompt, /Class 8 \(CBSE\)/);
    assert.match(prompt, /read aloud/);
    assert.match(prompt, /Energetic, upbeat/);
    assert.match(prompt, /can't do live or real-world things/);
    assert.match(prompt, /One small piece at a time/);
    assert.match(prompt, /Never pack several things into one reply/);
    assert.match(prompt, /isn't one for our chats\. It's out of my scope!/);
    assert.match(prompt, /Never treat a child's worry as out of scope/);
    assert.doesNotMatch(prompt, /You are only for learning/);
    assert.match(prompt, /keep a secret from their parents/);
    assert.match(prompt, /Childline at 1098/);
    assert.match(prompt, /cricket/);
  });

  test("keeps the greeting in the chat history the model sees", () => {
    const history = toModelHistory(withOpeningTurn([
      { role: "assistant", content: "Hey Saiish! How was school today?" },
      { role: "user", content: "Good" },
    ]));
    assert.deepEqual(history.map((m) => m.role), ["user", "assistant", "user"]);
    assert.equal(history[1].content, "Hey Saiish! How was school today?");
  });
});

describe("companion voice", () => {
  const v = (name: string, lang: string) => ({ name, lang, local: true });
  test("prefers natural, lively voices and avoids the slow default", () => {
    const mac = [v("Rishi", "en-IN"), v("Aaron", "en-US"), v("Karen", "en-AU"), v("Samantha", "en-US"), v("Daniel (English (United Kingdom))", "en-GB"), v("Nicky", "en-US")];
    assert.equal(chooseVoice(mac)?.name, "Samantha");
    assert.equal(rankVoices(mac).at(-1)?.name, "Rishi");
    const edge = [...mac, v("Microsoft Neerja Online (Natural) - English (India)", "en-IN"), v("Microsoft Aria Online (Natural) - English (United States)", "en-US")];
    assert.equal(chooseVoice(edge)?.name, "Microsoft Neerja Online (Natural) - English (India)");
    assert.equal(chooseVoice(edge, "Karen")?.name, "Karen", "a voice the child picked wins");
    assert.equal(chooseVoice([...mac, v("Lekha", "hi-IN")], null, "hi")?.name, "Lekha", "Hindi speakers get a Hindi voice");
  });
});

describe("voice gender and pacing", () => {
  const v = (name: string, lang: string) => ({ name, lang, local: true });
  const mac = [v("Rishi", "en-IN"), v("Samantha", "en-US"), v("Daniel (English (United Kingdom))", "en-GB"), v("Karen", "en-AU"), v("Aaron", "en-US"), v("Lekha", "hi-IN")];

  test("knows common voices' gender, including Indian and Edge Natural voices", () => {
    assert.equal(voiceGender("Samantha"), "female");
    assert.equal(voiceGender("Microsoft Neerja Online (Natural) - English (India)"), "female");
    assert.equal(voiceGender("Microsoft Prabhat Online (Natural) - English (India)"), "male");
    assert.equal(voiceGender("Google UK English Male"), "male");
    assert.equal(voiceGender("Google UK English Female"), "female");
    assert.equal(voiceGender("Google US English"), null);
  });

  test("picks only voices of the parent's chosen gender", () => {
    assert.equal(chooseVoice(mac, null, "en", "female")?.name, "Samantha");
    assert.equal(voiceGender(chooseVoice(mac, null, "en", "male")!.name), "male");
    assert.notEqual(chooseVoice(mac, null, "en", "male")?.name, "Rishi", "the slow voice stays last even among male voices");
    assert.equal(chooseVoice(mac, "Samantha", "en", "male")?.name !== "Samantha", true, "a saved voice of the other gender is not used");
    assert.deepEqual(voicesForGender([v("Google US English", "en-US")], "male").map((x) => x.name), ["Google US English"], "falls back to unlabelled voices");
  });

  test("speaks sentence by sentence, keeping tiny exclamations with the next sentence", () => {
    assert.deepEqual(speechChunks("Ooh! Earth spins once a day. Want to know why?"), ["Ooh! Earth spins once a day.", "Want to know why?"]);
    assert.deepEqual(speechChunks("No full stop here"), ["No full stop here"]);
  });
});

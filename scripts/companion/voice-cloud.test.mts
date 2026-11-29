import assert from "node:assert/strict";
import { test } from "node:test";
import { cloudVoiceOf, voiceLabel } from "../../src/features/companion/cloud-voices";
import { chooseVoice, cloudPieces, savedVoiceName, type VoiceOption } from "../../src/features/companion/voice";
import { toWav, wavFromPcm } from "../../src/features/companion/wav";

const cloud: VoiceOption[] = [
  { name: "gemini:Leda", lang: "en-IN", local: false, cloud: true, gender: "female", label: "Leda · youthful" },
  { name: "gemini:Puck", lang: "en-IN", local: false, cloud: true, gender: "male", label: "Puck · upbeat" },
];
const device: VoiceOption[] = [
  { name: "Samantha", lang: "en-US", local: true },
  { name: "Daniel", lang: "en-GB", local: true },
];

test("natural voices are chosen first, by gender", () => {
  assert.equal(chooseVoice([...cloud, ...device], null, "en", "female")?.name, "gemini:Leda");
  assert.equal(chooseVoice([...cloud, ...device], null, "en", "male")?.name, "gemini:Puck");
});

test("an old device-voice choice moves to the natural voice; a new device choice is kept", () => {
  assert.equal(chooseVoice([...cloud, ...device], "Samantha", "en", "female")?.name, "gemini:Leda");
  assert.equal(chooseVoice([...cloud, ...device], "browser:Samantha", "en", "female")?.name, "Samantha");
  assert.equal(chooseVoice(device, "Samantha", "en", "female")?.name, "Samantha", "no natural voices: keep the old choice");
  assert.equal(chooseVoice(device, "gemini:Leda", "en", "female")?.name, "Samantha", "natural voice off: best device voice");
  assert.equal(savedVoiceName(cloud[0]), "gemini:Leda");
  assert.equal(savedVoiceName(device[0]), "browser:Samantha");
});

test("labels", () => {
  assert.equal(voiceLabel("gemini:Leda"), "Leda · youthful");
  assert.equal(voiceLabel("Samantha"), "Samantha");
  assert.equal(cloudVoiceOf("gemini:Nobody"), null);
});

test("a reply is spoken in as few requests as possible", () => {
  const reply = "Hey Tejas! Great to hear your voice. What are we getting up to today? Fancy talking about space, or maybe a tricky chess puzzle? I love both.";
  assert.deepEqual(cloudPieces(reply), [reply]);
  const long = Array.from({ length: 30 }, (_, i) => `This is sentence number ${i + 1}.`).join(" ");
  const pieces = cloudPieces(long);
  assert.ok(pieces.length >= 2 && pieces.every((p) => p.length <= 580));
  assert.equal(pieces.join(" "), long);
});

test("audio from the model becomes a WAV file", () => {
  const pcm = new Uint8Array([1, 2, 3, 4]);
  const wav = toWav(pcm, "audio/L16;codec=pcm;rate=24000");
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), "RIFF");
  assert.equal(new DataView(wav.buffer).getUint32(24, true), 24000);
  assert.equal(wav.length, 48);
  const already = wavFromPcm(pcm, 16000);
  assert.equal(toWav(already, "audio/wav"), already, "WAV passes through");
});

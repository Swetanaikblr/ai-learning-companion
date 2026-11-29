"use client";

import { CLOUD_PREFIX, CLOUD_VOICES, cloudVoiceOf, isCloudVoice } from "./cloud-voices";

// Free voice in the browser: speech synthesis (talking) and speech recognition
// (listening). No API key or server is involved. Listening works in Chrome,
// Edge and Safari; where it is missing the child types instead.

export interface VoiceOption {
  name: string;
  lang: string;
  local: boolean;
  /** Natural AI voice (Gemini), spoken through the server. */
  cloud?: boolean;
  gender?: VoiceGender;
  label?: string;
}

export function speechSupported() {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}

type RecognitionCtor = new () => SpeechRecognitionLike;
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function listeningSupported() {
  return recognitionCtor() !== null;
}

/** Novelty or very flat voices that don't suit a cheerful friend. */
const UNSUITABLE = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|ralph|kathy|princess|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley)\b/i;
/** Neural / natural / enhanced voices sound far more human than standard ones. */
const NATURAL = /natural|neural|premium|enhanced|online/i;
/** Bright, friendly voices that are commonly available (Chrome, Edge, macOS, Windows). */
const LIVELY = /google us english|google uk english female|samantha|ava|zoe|allison|aria|jenny|ana|emma|michelle|neerja|veena|isha|karen|serena|tessa|moira|nicky/i;

export type VoiceGender = "female" | "male";

// Browsers don't say whether a voice is female or male, so known voice names
// (macOS, iOS, Windows, Chrome, Edge, Android, incl. Indian voices) are used.
const FEMALE = /\b(samantha|karen|moira|tessa|veena|isha|lekha|kalpana|neerja|swara|heera|aria|jenny|emma|ava|zoe|allison|susan|victoria|kate|serena|fiona|catherine|martha|nicky|zira|hazel|libby|sonia|natasha|michelle|ana|joanna|salli|kimberly|ivy|amy|female|woman|sangeeta|aditi|raveena|priya|ananya)\b/i;
const MALE = /\b(rishi|aaron|arthur|daniel|gordon|alex|tom|oliver|david|mark|guy|ryan|prabhat|madhur|hemant|ravi|george|james|william|brian|matthew|justin|joey|eric|christopher|roger|steffan|thomas|lee|male|man|aarav|kunal|arjun)\b/i;

/** "female", "male", or null when the voice's name doesn't say. */
export function voiceGender(name: string): VoiceGender | null {
  if (/\bfemale\b/i.test(name)) return "female";
  if (/\bmale\b/i.test(name)) return "male";
  return FEMALE.test(name) ? "female" : MALE.test(name) ? "male" : null;
}

/** Voices of the parent's chosen gender, plus unlabelled ones only if none match. */
export function voicesForGender(voices: VoiceOption[], gender?: VoiceGender | null) {
  if (!gender) return voices;
  const genderOf = (v: VoiceOption) => v.gender ?? voiceGender(v.name);
  const matching = voices.filter((v) => genderOf(v) === gender);
  return matching.length ? matching : voices.filter((v) => genderOf(v) === null);
}

/** The most natural of the common voices on each platform. */
const FAVOURITE = /google us english|samantha|aria|jenny|neerja/i;

/** Best voices first: natural ones, then lively ones; Indian English or Hindi preferred within each. */
export function rankVoices(voices: VoiceOption[], language = "en") {
  const local = (v: VoiceOption) => (language === "hi" ? /^hi/i.test(v.lang) : /^en[-_]IN/i.test(v.lang));
  const score = (v: VoiceOption) =>
    // Natural AI voices first, in their listed order.
    (v.cloud ? 100 - CLOUD_VOICES.findIndex((c) => CLOUD_PREFIX + c.name === v.name) * 0.1 : 0) +
    (NATURAL.test(v.name) ? 8 : 0) + (LIVELY.test(v.name) ? 4 : 0) + (FAVOURITE.test(v.name) ? 2 : 0) + (local(v) ? (language === "hi" ? 20 : 2) : 0) + (/^en[-_](US|GB|AU)/i.test(v.lang) ? 1 : 0) - (/rishi/i.test(v.name) ? 3 : 0);
  return [...voices].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
}

export function isRecommendedVoice(v: VoiceOption) {
  return Boolean(v.cloud) || NATURAL.test(v.name) || LIVELY.test(v.name);
}

let cloudList: Promise<VoiceOption[]> | null = null;
/** The natural AI voices, if the server has them switched on (asked once per page load). */
function cloudVoices(): Promise<VoiceOption[]> {
  cloudList ??= fetch("/api/kids/speech")
    .then((r) => (r.ok ? (r.json() as Promise<{ enabled: boolean }>) : { enabled: false }))
    .then((d) => (d.enabled ? CLOUD_VOICES.map((v) => ({ name: CLOUD_PREFIX + v.name, lang: "en-IN", local: false, cloud: true, gender: v.gender, label: v.label })) : []))
    .catch(() => []);
  return cloudList;
}

/** Voices load asynchronously in some browsers; resolves once they are available (or after 1.5 s). */
export async function loadVoices(): Promise<VoiceOption[]> {
  const [cloud, browser] = await Promise.all([cloudVoices(), browserVoices()]);
  return [...cloud, ...browser];
}

function browserVoices(): Promise<VoiceOption[]> {
  if (!speechSupported()) return Promise.resolve([]);
  const read = () =>
    window.speechSynthesis
      .getVoices()
      .filter((v) => /^(en|hi)(-|_|$)/i.test(v.lang) && !UNSUITABLE.test(v.name))
      .map((v) => ({ name: v.name, lang: v.lang, local: v.localService }));
  const now = read();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => resolve(read());
    window.speechSynthesis.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, 1500);
  });
}

/** The saved voice (if it fits the parent's chosen gender), else the liveliest, most natural one of that gender. */
/** How a picked voice is saved: natural voices as "gemini:<Name>", device voices as "browser:<name>". */
export const savedVoiceName = (v: VoiceOption) => (v.cloud ? v.name : `${BROWSER_PREFIX}${v.name}`);
const BROWSER_PREFIX = "browser:";

export function chooseVoice(voices: VoiceOption[], preferred?: string | null, language = "en", gender?: VoiceGender | null) {
  const allowed = voicesForGender(voices, gender);
  // A device voice saved before natural voices existed (no "browser:" prefix) gives way to a natural voice.
  const legacy = Boolean(preferred) && !preferred!.startsWith(BROWSER_PREFIX) && !isCloudVoice(preferred);
  const wanted = preferred?.startsWith(BROWSER_PREFIX) ? preferred.slice(BROWSER_PREFIX.length) : preferred;
  if (wanted && !(legacy && allowed.some((v) => v.cloud))) {
    const match = allowed.find((v) => v.name === wanted);
    if (match) return match;
  }
  return rankVoices(allowed, language)[0] ?? rankVoices(voices, language)[0] ?? null;
}

export interface SpeakOptions {
  voiceName?: string | null;
  lang?: string;
  rate?: number;
  pitch?: number;
  onStart?: () => void;
  onEnd?: () => void;
  /** "not-allowed" means the browser wants a tap first (autoplay rules). */
  onError?: (error: string) => void;
}

/** Splits text into sentences (keeping very short ones together) so speech can pause between them. */
export function speechChunks(text: string) {
  const sentences = text
    .replace(/\s+/g, " ")
    .trim()
    .match(/[^.!?।]+[.!?।]+["')\]]*|[^.!?।]+$/g)
    ?.map((s) => s.trim())
    .filter(Boolean) ?? [];
  const chunks: string[] = [];
  for (const sentence of sentences) {
    const last = chunks.at(-1);
    // "Ooh!" or "Yes!" flows better attached to the next words.
    if (last && last.split(" ").length <= 2) chunks[chunks.length - 1] = `${last} ${sentence}`;
    else chunks.push(sentence);
  }
  return chunks;
}

/** Pause between sentences, like a friend taking a breath. */
const SENTENCE_PAUSE_MS = 280;
/** Chrome can drop an utterance spoken right after cancel(); wait this long first. */
const AFTER_CANCEL_MS = 120;
/** No sound after this long: try again once, then ask for a tap. */
const START_TIMEOUT_MS = 2500;
let speakGeneration = 0;
// Chrome may garbage-collect an utterance mid-speech and never fire its events; keep references.
const live = new Set<SpeechSynthesisUtterance>();

/**
 * Unlocks speech for later replies. Safari (and some Chrome setups) only allow
 * speech that starts from a tap, so call this inside click handlers.
 */
export function primeSpeech() {
  unlockAudio();
  if (!speechSupported()) return;
  const synth = window.speechSynthesis;
  if (synth.paused) synth.resume();
  if (synth.speaking || synth.pending) return;
  const u = new SpeechSynthesisUtterance(" ");
  u.volume = 0;
  live.add(u);
  u.onend = u.onerror = () => live.delete(u);
  synth.speak(u);
}

/**
 * Speaks text sentence by sentence with short pauses, replacing anything still
 * being said. Recovers when the browser's speech engine gets stuck; if it still
 * can't start, reports "not-allowed" so the page can ask for a tap. Returns a
 * function that stops it.
 */
export function speak(text: string, options: SpeakOptions = {}) {
  stopCloud();
  if (isCloudVoice(options.voiceName) && cloudAvailable() && audioSupported() && text.trim()) {
    // Silence any browser voice still talking.
    speakGeneration++;
    if (speechSupported()) window.speechSynthesis.cancel();
    return speakCloud(text, options);
  }
  return speakBrowser(isCloudVoice(options.voiceName) ? { ...options, voiceName: browserStandIn(options.voiceName) } : options, text);
}

function speakBrowser(options: SpeakOptions, text: string) {
  if (!speechSupported() || !text.trim()) {
    options.onEnd?.();
    return () => {};
  }
  const synth = window.speechSynthesis;
  const busy = synth.speaking || synth.pending;
  synth.cancel();
  const generation = ++speakGeneration;
  const chunks = speechChunks(text);
  const voice = options.voiceName ? synth.getVoices().find((v) => v.name === options.voiceName) : undefined;
  let started = false;
  let finished = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
  };
  const current = () => generation === speakGeneration && !finished;
  const finish = (error?: string) => {
    if (finished) return;
    finished = true;
    timers.forEach(clearTimeout);
    clearInterval(keepAlive);
    if (error) options.onError?.(error);
    options.onEnd?.();
  };

  const sayChunk = (i: number, attempt = 0) => {
    if (!current()) return;
    if (i >= chunks.length) return finish();
    if (synth.paused) synth.resume();
    const utterance = new SpeechSynthesisUtterance(chunks[i]);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = options.lang ?? "en-IN";
    }
    // Lively but unhurried: a touch brighter than default, at a natural speed.
    utterance.rate = options.rate ?? 1.02;
    utterance.pitch = options.pitch ?? 1.12;
    let began = false;
    live.add(utterance);
    utterance.onstart = () => {
      began = true;
      if (!started) {
        started = true;
        options.onStart?.();
      }
    };
    utterance.onend = () => {
      live.delete(utterance);
      if (!current()) return;
      later(() => sayChunk(i + 1), SENTENCE_PAUSE_MS);
    };
    utterance.onerror = (event) => {
      live.delete(utterance);
      if (!current() || event.error === "interrupted" || event.error === "canceled") return;
      finish(event.error);
    };
    synth.speak(utterance);
    // Watchdog: the engine sometimes accepts an utterance and never plays it.
    later(() => {
      if (began || !current()) return;
      if (attempt === 0) {
        synth.cancel();
        later(() => sayChunk(i, 1), AFTER_CANCEL_MS);
      } else {
        synth.cancel();
        finish("not-allowed");
      }
    }, START_TIMEOUT_MS);
  };

  // Chrome pauses long speech after ~15 seconds; a gentle resume keeps it going.
  const keepAlive = setInterval(() => {
    if (current() && synth.speaking && !synth.paused) synth.resume();
  }, 10_000);
  if (busy) later(() => sayChunk(0), AFTER_CANCEL_MS);
  else sayChunk(0);

  return () => {
    if (generation === speakGeneration) {
      speakGeneration++;
      synth.cancel();
    }
    finished = true;
    timers.forEach(clearTimeout);
    clearInterval(keepAlive);
  };
}

export function stopSpeaking() {
  speakGeneration++;
  stopCloud();
  if (speechSupported()) window.speechSynthesis.cancel();
}

// ------------------------------------------------------------ natural AI voice

let audioContext: AudioContext | null = null;
/** While the server can't give us the natural voice, use the browser voice: for good (not set up, signed out) or for a minute (rate limit). */
let cloudDownUntil = 0;
const cloudAvailable = () => Date.now() >= cloudDownUntil;
let stopCloud: () => void = () => {};
/** Recently spoken clips, so repeated lines (greetings, "Got it!") play instantly. */
const clipCache = new Map<string, ArrayBuffer>();

function audioSupported() {
  return typeof window !== "undefined" && Boolean(window.AudioContext ?? (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext);
}
function audio() {
  if (!audioContext) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audioContext = new Ctor();
  }
  return audioContext;
}
/** Inside a tap: wake the audio output so replies that arrive later can play (Safari/iOS). */
function unlockAudio() {
  if (!audioSupported()) return;
  const ctx = audio();
  if (ctx.state === "suspended") void ctx.resume();
  const silent = ctx.createBufferSource();
  silent.buffer = ctx.createBuffer(1, 1, 22050);
  silent.connect(ctx.destination);
  silent.start();
}

/** A browser voice of the same gender, for when the natural voice isn't available. */
function browserStandIn(cloudName: string | null | undefined) {
  if (!speechSupported()) return null;
  const gender = cloudVoiceOf(cloudName)?.gender ?? null;
  const voices = window.speechSynthesis
    .getVoices()
    .filter((v) => /^(en|hi)(-|_|$)/i.test(v.lang) && !UNSUITABLE.test(v.name))
    .map((v) => ({ name: v.name, lang: v.lang, local: v.localService }));
  return chooseVoice(voices, null, "en", gender)?.name ?? null;
}

/** Sentences grouped into as few pieces as possible (the free tier allows only a few requests a minute). */
export function cloudPieces(text: string, maxChars = 580) {
  const pieces: string[] = [];
  for (const sentence of speechChunks(text)) {
    const last = pieces.at(-1);
    if (last && last.length + sentence.length + 1 <= maxChars) pieces[pieces.length - 1] = `${last} ${sentence}`;
    else pieces.push(sentence.slice(0, maxChars));
  }
  return pieces;
}

function speakCloud(text: string, options: SpeakOptions) {
  const voice = cloudVoiceOf(options.voiceName)!.name;
  const pieces = cloudPieces(text);
  const controller = new AbortController();
  const ctx = audio();
  let source: AudioBufferSourceNode | null = null;
  let stopped = false;
  let started = false;
  let fellBack: (() => void) | null = null;
  const clips: Promise<AudioBuffer>[] = [];

  const fetchClip = async (piece: string) => {
    const key = `${voice}|${piece}`;
    let bytes = clipCache.get(key);
    if (!bytes) {
      const res = await fetch("/api/kids/speech", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: piece, voice }), signal: controller.signal });
      if (!res.ok) {
        // Not set up, signed out or out of quota: stop asking for this page load.
        if (res.status === 429) cloudDownUntil = Date.now() + 60_000;
        else if ([401, 404, 503].includes(res.status)) cloudDownUntil = Number.POSITIVE_INFINITY;
        throw new Error(`speech ${res.status}`);
      }
      bytes = await res.arrayBuffer();
      clipCache.set(key, bytes.slice(0));
      if (clipCache.size > 40) clipCache.delete(clipCache.keys().next().value!);
    }
    // decodeAudioData detaches the buffer it is given, so decode a copy.
    return ctx.decodeAudioData(bytes.slice(0));
  };
  const clip = (i: number) => (clips[i] ??= fetchClip(pieces[i]));

  const finish = () => {
    if (stopped) return;
    stopped = true;
    options.onEnd?.();
  };
  const fallBack = (from: number) => {
    // Say the rest in the browser voice so the child still hears every word.
    if (stopped) return;
    const rest = pieces.slice(from).join(" ");
    stopped = true;
    fellBack = speakBrowser({ ...options, voiceName: browserStandIn(options.voiceName), onStart: started ? undefined : options.onStart }, rest);
  };

  const play = async (i: number) => {
    if (stopped) return;
    if (i >= pieces.length) return finish();
    let buffer: AudioBuffer;
    try {
      buffer = await clip(i);
      if (i + 1 < pieces.length) void clip(i + 1).catch(() => {});
    } catch {
      if (!controller.signal.aborted) fallBack(i);
      return;
    }
    if (stopped) return;
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
      if (ctx.state === "suspended") {
        // The browser wants a tap before it plays sound.
        stopped = true;
        options.onError?.("not-allowed");
        options.onEnd?.();
        return;
      }
    }
    source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = () => {
      source = null;
      if (!stopped) setTimeout(() => void play(i + 1), 150);
    };
    source.start();
    if (!started) {
      started = true;
      options.onStart?.();
    }
  };
  void play(0);

  const stop = () => {
    if (!stopped) stopped = true;
    controller.abort();
    try {
      source?.stop();
    } catch {
      // already stopped
    }
    source = null;
    fellBack?.();
  };
  stopCloud = stop;
  return stop;
}

export interface ListenOptions {
  lang?: string;
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onStart?: () => void;
  onEnd?: () => void;
  /** "not-allowed" (microphone blocked), "no-speech", "network", … */
  onError?: (error: string) => void;
}

/** Listens for one spoken sentence. Returns a function that stops listening. */
export function listen(options: ListenOptions) {
  const Ctor = recognitionCtor();
  if (!Ctor) {
    options.onError?.("unsupported");
    return () => {};
  }
  const recognition = new Ctor();
  recognition.lang = options.lang ?? "en-IN";
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  let finalText = "";
  recognition.onstart = () => options.onStart?.();
  recognition.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (result.isFinal) finalText += result[0].transcript;
      else interim += result[0].transcript;
    }
    if (interim) options.onInterim?.(interim);
  };
  recognition.onerror = (event) => options.onError?.(event.error);
  recognition.onend = () => {
    if (finalText.trim()) options.onFinal(finalText.trim());
    options.onEnd?.();
  };
  try {
    recognition.start();
  } catch {
    options.onError?.("busy");
  }
  return () => {
    try {
      recognition.stop();
    } catch {
      // already stopped
    }
  };
}

export interface ContinuousListenOptions {
  lang?: string;
  /** Called as the child speaks: everything confirmed so far, and the words still being recognised. */
  onText: (finalText: string, interim: string) => void;
  onError?: (error: string) => void;
}

/**
 * Listens until stopped (e.g. while a child reads a whole page aloud). Browsers
 * end recognition after pauses, so it quietly restarts while still active.
 */
export function listenContinuously(options: ContinuousListenOptions) {
  const Ctor = recognitionCtor();
  if (!Ctor) {
    options.onError?.("unsupported");
    return () => {};
  }
  let active = true;
  let finalText = "";
  let recognition: SpeechRecognitionLike | null = null;
  const begin = () => {
    if (!active) return;
    recognition = new Ctor();
    recognition.lang = options.lang ?? "en-IN";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) finalText = `${finalText} ${result[0].transcript}`.trim();
        else interim += result[0].transcript;
      }
      options.onText(finalText, interim);
    };
    recognition.onerror = (event) => {
      if (event.error === "no-speech" || event.error === "aborted") return;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") active = false;
      options.onError?.(event.error);
    };
    recognition.onend = () => {
      if (active) setTimeout(begin, 250);
    };
    try {
      recognition.start();
    } catch {
      // already started
    }
  };
  begin();
  return () => {
    active = false;
    try {
      recognition?.stop();
    } catch {
      // already stopped
    }
  };
}

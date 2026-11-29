"use client";

// Free voice in the browser: speech synthesis (talking) and speech recognition
// (listening). No API key or server is involved. Listening works in Chrome,
// Edge and Safari; where it is missing the child types instead.

export interface VoiceOption {
  name: string;
  lang: string;
  local: boolean;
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
  const matching = voices.filter((v) => voiceGender(v.name) === gender);
  return matching.length ? matching : voices.filter((v) => voiceGender(v.name) === null);
}

/** The most natural of the common voices on each platform. */
const FAVOURITE = /google us english|samantha|aria|jenny|neerja/i;

/** Best voices first: natural ones, then lively ones; Indian English or Hindi preferred within each. */
export function rankVoices(voices: VoiceOption[], language = "en") {
  const local = (v: VoiceOption) => (language === "hi" ? /^hi/i.test(v.lang) : /^en[-_]IN/i.test(v.lang));
  const score = (v: VoiceOption) =>
    (NATURAL.test(v.name) ? 8 : 0) + (LIVELY.test(v.name) ? 4 : 0) + (FAVOURITE.test(v.name) ? 2 : 0) + (local(v) ? (language === "hi" ? 20 : 2) : 0) + (/^en[-_](US|GB|AU)/i.test(v.lang) ? 1 : 0) - (/rishi/i.test(v.name) ? 3 : 0);
  return [...voices].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
}

export function isRecommendedVoice(v: VoiceOption) {
  return NATURAL.test(v.name) || LIVELY.test(v.name);
}

/** Voices load asynchronously in some browsers; resolves once they are available (or after 1.5 s). */
export function loadVoices(): Promise<VoiceOption[]> {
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
export function chooseVoice(voices: VoiceOption[], preferred?: string | null, language = "en", gender?: VoiceGender | null) {
  const allowed = voicesForGender(voices, gender);
  if (preferred) {
    const match = allowed.find((v) => v.name === preferred);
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
  if (speechSupported()) window.speechSynthesis.cancel();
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

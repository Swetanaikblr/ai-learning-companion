import "server-only";
import { getServerEnv } from "@/lib/env/server";
import { toWav } from "./wav";

/*
 * The companion's natural voice: Gemini text-to-speech. Returns a WAV file.
 * Free-tier keys have daily limits; callers fall back to the browser voice.
 */

export class SpeechError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export const MAX_SPEECH_CHARS = 600;

export function isSpeechConfigured() {
  return Boolean(getServerEnv().GEMINI_API_KEY);
}

/** Gemini voice models to try in turn: each has its own (small) free-tier limit per minute. */
const MODELS = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"];
/** Models that said "too many requests", until when (per server instance). */
const restingUntil = new Map<string, number>();

function modelsToTry() {
  const preferred = getServerEnv().GEMINI_TTS_MODEL;
  const now = Date.now();
  return [preferred, ...MODELS.filter((m) => m !== preferred)].filter((m) => (restingUntil.get(m) ?? 0) <= now);
}

/**
 * Speaks text in a Gemini voice. Only the words themselves are sent: style
 * instructions in the text get read aloud by these models. Tries the next
 * model when one is rate-limited; 429 when all are resting.
 */
export async function synthesize(text: string, voice: string): Promise<Uint8Array> {
  const env = getServerEnv();
  if (!env.GEMINI_API_KEY) throw new SpeechError("The natural voice isn't set up.", 503);
  for (const model of modelsToTry()) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": env.GEMINI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text }] }],
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
      }),
      signal: AbortSignal.timeout(25_000),
    }).catch(() => null);
    if (!res) continue;
    if (res.status === 429 || res.status === 404 || res.status === 403) {
      // Rate-limited (or not available to this key): rest it for the time Google asks, then move on.
      const detail = await res.text().catch(() => "");
      const wait = Number(/retry in ([\d.]+)s/i.exec(detail)?.[1] ?? 60);
      restingUntil.set(model, Date.now() + (res.status === 429 ? Math.min(wait, 3600) : 3600) * 1000);
      continue;
    }
    if (!res.ok) {
      console.error("speech: Gemini TTS failed", model, res.status, (await res.text().catch(() => "")).slice(0, 200));
      continue;
    }
    const data = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] } }[] };
    const audio = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
    if (audio?.data) return toWav(new Uint8Array(Buffer.from(audio.data, "base64")), audio.mimeType ?? "");
  }
  throw new SpeechError("The natural voice is resting for a minute.", 429);
}

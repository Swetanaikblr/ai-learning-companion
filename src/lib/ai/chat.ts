import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { getServerEnv } from "@/lib/env/server";
import { getAnthropic } from "./anthropic";

/*
 * One streaming chat interface for the tutor and the voice companion, so the
 * AI behind them is a setting (AI_PROVIDER), not code:
 *   - anthropic: Claude through the official SDK (recommended for launch);
 *   - gemini, groq, ollama: their OpenAI-compatible chat endpoints (free tiers / local, for testing).
 */

export type AiProvider = "anthropic" | "gemini" | "groq" | "ollama";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  system: string;
  messages: ChatTurn[];
  maxTokens: number;
  /** Photos sent with the last user message (base64), e.g. answer sheets to read. */
  images?: { mimeType: "image/jpeg" | "image/png" | "image/webp"; data: string }[];
  /** Lower for exact work such as reading handwriting or marking (default 0.7). */
  temperature?: number;
  /** Quick replies (companion) or a bit more care (tutor); used where the provider supports it. */
  effort?: "low" | "medium";
  signal?: AbortSignal;
  onText?: (text: string) => void;
}

export interface ChatResult {
  text: string;
  /** "refusal" when the model declined for safety reasons. */
  stopReason: "end" | "length" | "refusal" | "other";
  model: string;
  provider: AiProvider;
  usage: { inputTokens: number | null; outputTokens: number | null };
}

const OPENAI_COMPATIBLE: Record<Exclude<AiProvider, "anthropic">, { baseUrl: () => string; key: () => string | undefined; model: () => string }> = {
  gemini: {
    baseUrl: () => "https://generativelanguage.googleapis.com/v1beta/openai",
    key: () => getServerEnv().GEMINI_API_KEY,
    model: () => getServerEnv().GEMINI_MODEL,
  },
  groq: {
    baseUrl: () => "https://api.groq.com/openai/v1",
    key: () => getServerEnv().GROQ_API_KEY,
    model: () => getServerEnv().GROQ_MODEL,
  },
  ollama: {
    baseUrl: () => `${(getServerEnv().OLLAMA_BASE_URL ?? "http://localhost:11434").replace(/\/+$/, "")}/v1`,
    key: () => undefined,
    model: () => getServerEnv().OLLAMA_MODEL,
  },
};

function isConfigured(provider: AiProvider) {
  const env = getServerEnv();
  switch (provider) {
    case "anthropic":
      return Boolean(env.ANTHROPIC_API_KEY);
    case "gemini":
      return Boolean(env.GEMINI_API_KEY);
    case "groq":
      return Boolean(env.GROQ_API_KEY);
    case "ollama":
      return Boolean(env.OLLAMA_BASE_URL);
  }
}

/** The provider in use: AI_PROVIDER when it is set up, else the first one with credentials. */
export function getChatProvider(): AiProvider | null {
  const chosen = getServerEnv().AI_PROVIDER;
  if (chosen) return isConfigured(chosen) ? chosen : null;
  return (["anthropic", "gemini", "groq", "ollama"] as const).find(isConfigured) ?? null;
}

export function isChatConfigured() {
  return getChatProvider() !== null;
}

/** Name and model of the provider in use, for status displays (never a key). */
export function describeChatProvider() {
  const provider = getChatProvider();
  if (!provider) return null;
  const model = provider === "anthropic" ? getServerEnv().ANTHROPIC_MODEL : OPENAI_COMPATIBLE[provider].model();
  return { provider, model };
}

export async function streamChat(request: ChatRequest): Promise<ChatResult> {
  const provider = getChatProvider();
  if (!provider) throw new Error("No AI provider is configured (set AI_PROVIDER and its API key in .env.local).");
  return provider === "anthropic" ? streamAnthropic(request) : streamOpenAiCompatible(provider, request);
}

/** Index of the last user message (where photos are attached). */
const lastUserIndex = (messages: ChatTurn[]) => messages.findLastIndex((m) => m.role === "user");

async function streamAnthropic({ system, messages, maxTokens, images, effort = "low", signal, onText }: ChatRequest): Promise<ChatResult> {
  const at = images?.length ? lastUserIndex(messages) : -1;
  const stream = getAnthropic().beta.messages.stream(
    {
      model: getServerEnv().ANTHROPIC_MODEL,
      max_tokens: maxTokens,
      system,
      messages: messages.map((m, i) =>
        i === at
          ? {
              role: m.role,
              content: [
                ...images!.map((img) => ({ type: "image" as const, source: { type: "base64" as const, media_type: img.mimeType, data: img.data } })),
                { type: "text" as const, text: m.content },
              ],
            }
          : m,
      ),
      thinking: { type: "adaptive" },
      output_config: { effort },
      // If a request is declined by a safety classifier, retry it on a suitable fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    },
    { signal },
  );
  if (onText) stream.on("text", onText);
  const message = await stream.finalMessage();
  const text = message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  return {
    text,
    stopReason: message.stop_reason === "refusal" ? "refusal" : message.stop_reason === "max_tokens" ? "length" : message.stop_reason === "end_turn" ? "end" : "other",
    model: message.model,
    provider: "anthropic",
    usage: { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens },
  };
}

/** Streams from an OpenAI-compatible /chat/completions endpoint (Server-Sent Events). */
async function streamOpenAiCompatible(provider: Exclude<AiProvider, "anthropic">, { system, messages, maxTokens, images, temperature = 0.7, signal, onText }: ChatRequest): Promise<ChatResult> {
  const config = OPENAI_COMPATIBLE[provider];
  const at = images?.length ? lastUserIndex(messages) : -1;
  const turns = messages.map((m, i) =>
    i === at
      ? { role: m.role, content: [{ type: "text", text: m.content }, ...images!.map((img) => ({ type: "image_url", image_url: { url: `data:${img.mimeType};base64,${img.data}` } }))] }
      : m,
  );
  const timeout = images?.length ? 110_000 : 60_000;
  const model = config.model();
  const key = config.key();
  const send = () =>
    fetch(`${config.baseUrl()}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: system }, ...turns],
        // Thinking models count their reasoning in this limit, so leave room.
        max_tokens: Math.max(maxTokens, 2048),
        temperature,
        stream: true,
      }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
    });
  let res = await send();
  // Free tiers are sometimes briefly busy (503) or rate-limited (429): try once more.
  if (res.status === 503 || res.status === 429) {
    await res.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    res = await send();
  }
  if (!res.ok || !res.body) {
    const body = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`${provider} returned HTTP ${res.status}${body ? `: ${body}` : ""}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let finish: string | null = null;
  let usage: { prompt_tokens?: number; completion_tokens?: number } | undefined;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const data = line.startsWith("data:") ? line.slice(5).trim() : "";
      if (!data || data === "[DONE]") continue;
      let chunk: { choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[]; usage?: typeof usage };
      try {
        chunk = JSON.parse(data);
      } catch {
        continue;
      }
      const delta = chunk.choices?.[0]?.delta?.content;
      if (delta) {
        text += delta;
        onText?.(delta);
      }
      finish = chunk.choices?.[0]?.finish_reason ?? finish;
      if (chunk.usage) usage = chunk.usage;
    }
  }
  return {
    text,
    stopReason: finish === "content_filter" || finish === "safety" ? "refusal" : finish === "length" ? "length" : finish === "stop" ? "end" : "other",
    model,
    provider,
    usage: { inputTokens: usage?.prompt_tokens ?? null, outputTokens: usage?.completion_tokens ?? null },
  };
}

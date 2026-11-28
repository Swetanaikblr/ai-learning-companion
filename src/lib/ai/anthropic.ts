import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { getServerEnv, requireServerEnv } from "@/lib/env/server";

let client: Anthropic | undefined;

/** Shared Anthropic client (server only). The API key never leaves the server. */
export function getAnthropic(): Anthropic {
  client ??= new Anthropic({ apiKey: requireServerEnv("ANTHROPIC_API_KEY") });
  return client;
}

/** Default Claude model, overridable with ANTHROPIC_MODEL. */
export function getDefaultModel(): string {
  return getServerEnv().ANTHROPIC_MODEL;
}

export interface GenerateTextOptions {
  system?: string;
  messages: Anthropic.MessageParam[];
  maxTokens?: number;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
}

export interface GenerateTextResult {
  text: string;
  stopReason: string | null;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

/**
 * Minimal text-generation helper for feature modules to build on.
 *
 * - Streams under the hood (avoids HTTP timeouts on long answers) and returns the final message.
 * - Enables server-side refusal fallbacks, so a safety decline is retried on a suitable model.
 * - Always check `stopReason`: "refusal" means no model in the chain would answer.
 */
export async function generateText({
  system,
  messages,
  maxTokens = 16000,
  effort = "medium",
}: GenerateTextOptions): Promise<GenerateTextResult> {
  const stream = getAnthropic().beta.messages.stream({
    model: getDefaultModel(),
    max_tokens: maxTokens,
    system,
    messages,
    thinking: { type: "adaptive" },
    output_config: { effort },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  });
  const message = await stream.finalMessage();

  const text = message.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");

  return {
    text,
    stopReason: message.stop_reason,
    model: message.model,
    usage: { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens },
  };
}

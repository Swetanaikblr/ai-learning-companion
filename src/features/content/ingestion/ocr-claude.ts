import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { getAnthropic, getDefaultModel } from "@/lib/ai/anthropic";
import type { ImageMimeType, OcrPageText, OcrProvider } from "./types";

const SYSTEM = `You transcribe scanned pages of school textbooks (CBSE, grades 6-10) for a search index.
Rules:
- Copy the text exactly as printed, in its original language and script (Hindi stays in Devanagari). Never translate, summarise, correct or add content.
- Keep reading order. Put each heading on its own line, keeping its numbering exactly (for example "Chapter 3", "CHAPTER 3: Force and Pressure", "3.2 Contact Forces").
- Separate paragraphs with a blank line. Write table rows on separate lines with cells separated by " | ".
- For figures, transcribe only printed labels and captions. Skip page numbers and running headers.
- If a page has no readable text, return an empty string for it.`;

const pagesSchema = z.object({
  pages: z.array(z.object({ position: z.number().int().min(1), text: z.string() })),
});

const PAGES_FORMAT = {
  type: "json_schema" as const,
  schema: {
    type: "object",
    properties: {
      pages: {
        type: "array",
        items: {
          type: "object",
          properties: {
            position: { type: "integer", description: "1-based position of the page in the attached file" },
            text: { type: "string" },
          },
          required: ["position", "text"],
          additionalProperties: false,
        },
      },
    },
    required: ["pages"],
    additionalProperties: false,
  },
};

async function transcribe(content: Anthropic.Beta.BetaContentBlockParam[]): Promise<z.infer<typeof pagesSchema>> {
  const stream = getAnthropic().beta.messages.stream({
    model: getDefaultModel(),
    max_tokens: 64000,
    system: SYSTEM,
    messages: [{ role: "user", content }],
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: PAGES_FORMAT },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  });
  const message = await stream.finalMessage();

  if (message.stop_reason === "refusal") {
    throw new Error(`The OCR model declined these pages${message.stop_details?.category ? ` (${message.stop_details.category})` : ""}.`);
  }
  if (message.stop_reason === "max_tokens") {
    throw new Error("OCR output was cut off (too much text in one batch).");
  }
  const text = message.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");
  const parsed = pagesSchema.safeParse(JSON.parse(text));
  if (!parsed.success) throw new Error("OCR returned an unexpected format.");
  return parsed.data;
}

/** OCR with Claude's native PDF and image understanding (no native binaries, works on serverless). */
export function createClaudeOcr(): OcrProvider {
  return {
    name: `claude:${getDefaultModel()}`,

    async readPdfPages(pdf: Uint8Array, pageNumbers: number[], language: string): Promise<OcrPageText[]> {
      const result = await transcribe([
        {
          type: "document",
          source: { type: "base64", media_type: "application/pdf", data: Buffer.from(pdf).toString("base64") },
        },
        {
          type: "text",
          text: `Transcribe all ${pageNumbers.length} page(s) of the attached PDF. Expected language: ${language}. Return one entry per page with its position (1 to ${pageNumbers.length}).`,
        },
      ]);
      return result.pages
        .filter((p) => p.position >= 1 && p.position <= pageNumbers.length)
        .map((p) => ({ page: pageNumbers[p.position - 1], text: p.text }));
    },

    async readImage(image: Uint8Array, mimeType: ImageMimeType, language: string): Promise<string> {
      const result = await transcribe([
        { type: "image", source: { type: "base64", media_type: mimeType, data: Buffer.from(image).toString("base64") } },
        { type: "text", text: `Transcribe this scanned page. Expected language: ${language}. Return it as position 1.` },
      ]);
      return result.pages.map((p) => p.text).join("\n\n");
    },
  };
}

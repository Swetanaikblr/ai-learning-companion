import "server-only";
import { extractText, getDocumentProxy } from "unpdf";
import { getServerEnv } from "@/lib/env/server";
import { isImageType } from "./text";

/*
 * Reads the text of a study material: PDF text layers and Word files locally;
 * photos (a child's notebook) and scanned PDFs with Gemini's vision model.
 */

export class ReadError extends Error {}

const OCR_PROMPT = [
  "These are pages of a school student's study material (notes, notebook, worksheet or question paper).",
  "Write out all the text exactly as written, page by page: headings, lists, questions, answers and labels. Keep the student's own words and spelling.",
  "Describe any diagram in one short line in [square brackets]. Skip page decorations.",
  "Output plain text only. Start each page with '--- page N ---'. If something can't be read, write [unclear].",
  "Safety first: if any page or photo shows nudity, sexual content, graphic violence, self-harm or anything else not suitable for a child, reply with only one line: UNSAFE: <short reason>.",
].join("\n");

/** Text from images or a PDF via Gemini (native API, inline files; up to ~18 MB per call). */
async function geminiRead(files: { bytes: Uint8Array; mime: string }[]) {
  const env = getServerEnv();
  if (!env.GEMINI_API_KEY) throw new ReadError("Reading photos needs the AI to be switched on.");
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_MODEL}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": env.GEMINI_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [...files.map((f) => ({ inlineData: { mimeType: f.mime, data: Buffer.from(f.bytes).toString("base64") } })), { text: OCR_PROMPT }] }],
      generationConfig: { temperature: 0.1, maxOutputTokens: 16000 },
    }),
    signal: AbortSignal.timeout(100_000),
  });
  if (res.status === 429) throw new ReadError("The AI is busy reading other things. Try again in a minute.");
  if (!res.ok) throw new ReadError("The AI couldn't read these pages.");
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[] };
  const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
  // The model's own safety filter, or our check in the prompt, found the upload unsuitable for a child.
  if (/^UNSAFE\b/i.test(text) || data.candidates?.[0]?.finishReason === "SAFETY" || data.candidates?.[0]?.finishReason === "PROHIBITED_CONTENT") {
    throw new ReadError("This upload looks unsuitable for a child, so it wasn't added. If that's a mistake, upload a clearer photo of just the notes.");
  }
  return text;
}

/** Groups files so each AI call stays under the inline size limit. */
function batches(files: { bytes: Uint8Array; mime: string }[], maxBytes = 15 * 1024 * 1024, maxFiles = 8) {
  const out: (typeof files)[] = [];
  let current: typeof files = [];
  let size = 0;
  for (const f of files) {
    if (current.length && (size + f.bytes.length > maxBytes || current.length >= maxFiles)) {
      out.push(current);
      current = [];
      size = 0;
    }
    current.push(f);
    size += f.bytes.length;
  }
  if (current.length) out.push(current);
  return out;
}

async function readPdf(bytes: Uint8Array) {
  let pages: string[] = [];
  try {
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    pages = (await extractText(pdf, { mergePages: false })).text as string[];
  } catch {
    throw new ReadError("That PDF couldn't be opened.");
  }
  const text = pages.map((p, i) => `--- page ${i + 1} ---\n${p.trim()}`).join("\n\n");
  const letters = pages.join("").replace(/\s/g, "").length;
  // A scanned PDF (little or no text layer): let the AI read the page images.
  if (letters < Math.max(200, pages.length * 80)) {
    if (bytes.length > 15 * 1024 * 1024) throw new ReadError("This looks like a scanned PDF over 15 MB. Split it into smaller files so the AI can read it.");
    return { text: await geminiRead([{ bytes, mime: "application/pdf" }]), pages: pages.length, usedAi: true };
  }
  return { text, pages: pages.length, usedAi: false };
}

/** Reads all files of one material in order. */
export async function readMaterial(files: { bytes: Uint8Array; mime: string }[]) {
  const parts: string[] = [];
  let pages = 0;
  let usedAi = false;
  const images = files.filter((f) => isImageType(f.mime));
  for (const f of files.filter((x) => !isImageType(x.mime))) {
    if (f.mime === "application/pdf") {
      const r = await readPdf(f.bytes);
      parts.push(r.text);
      pages += r.pages;
      usedAi ||= r.usedAi;
    } else if (f.mime.includes("wordprocessingml")) {
      const mammoth = await import("mammoth");
      const { value } = await mammoth.extractRawText({ buffer: Buffer.from(f.bytes) });
      parts.push(value);
      pages += 1;
    } else {
      parts.push(new TextDecoder("utf-8", { fatal: false }).decode(f.bytes));
      pages += 1;
    }
  }
  for (const batch of batches(images)) {
    parts.push(await geminiRead(batch));
    pages += batch.length;
    usedAi = true;
  }
  const text = parts.join("\n\n").replace(/\u0000/g, "").trim();
  if (text.replace(/\s|-|page|\d/gi, "").length < 20) throw new ReadError("No readable text was found. For photos, use good light and keep the page flat.");
  return { text: text.slice(0, 400_000), pages, usedAi };
}

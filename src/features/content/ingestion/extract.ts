import { PDFDocument } from "pdf-lib";
import { extractText, getDocumentProxy } from "unpdf";
import { cleanPageText, needsOcr } from "./text";
import { extractTranscript, looksLikeTimestampedTranscript } from "./transcript";
import type { ExtractedPage, ExtractionResult, ImageMimeType, OcrProvider } from "./types";

/** Scanned pages sent to the OCR provider per request. */
export const OCR_BATCH_PAGES = 10;

/**
 * Text-less pages skipped without OCR: a few blank or picture-only pages in a
 * text document (at most 2, or 2% of a long book, and never more than 1 in 10).
 * More than that means a scanned document, which needs OCR.
 */
export function canSkipTextlessPages(textless: number, totalPages: number) {
  return textless <= Math.max(2, Math.floor(totalPages * 0.02)) && textless * 10 <= totalPages;
}

export class ExtractionError extends Error {
  constructor(
    message: string,
    readonly stage: "extract" | "ocr" = "extract",
  ) {
    super(message);
    this.name = "ExtractionError";
  }
}

export interface ExtractOptions {
  mimeType: string;
  language: string;
  /** Required only when the file has scanned pages. */
  ocr: OcrProvider | null;
  onProgress?: (message: string, details?: Record<string, unknown>) => Promise<void> | void;
}

/** Extracts per-page text from a supported file, running OCR on scanned pages. */
export async function extractDocument(bytes: Uint8Array, options: ExtractOptions): Promise<ExtractionResult> {
  switch (options.mimeType) {
    case "application/pdf":
      return extractPdf(bytes, options);
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return extractDocx(bytes);
    case "text/vtt":
    case "application/x-subrip":
      return extractTranscript(new TextDecoder("utf-8", { fatal: false }).decode(bytes), "subtitles");
    case "text/plain":
    case "text/markdown":
      return extractPlainText(bytes, options.mimeType);
    case "image/png":
    case "image/jpeg":
    case "image/webp":
      return extractImage(bytes, options.mimeType, options);
    default:
      throw new ExtractionError(`Unsupported file type: ${options.mimeType}`);
  }
}

/** Checks the file's leading bytes match the declared type (uploads can lie). */
export function sniffMatchesMime(bytes: Uint8Array, mimeType: string): boolean {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  switch (mimeType) {
    case "application/pdf":
      return starts(0x25, 0x50, 0x44, 0x46); // %PDF
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return starts(0x50, 0x4b, 0x03, 0x04); // ZIP
    case "image/png":
      return starts(0x89, 0x50, 0x4e, 0x47);
    case "image/jpeg":
      return starts(0xff, 0xd8, 0xff);
    case "image/webp":
      return starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45; // RIFF....WE(BP)
    case "text/plain":
    case "text/markdown":
    case "application/x-subrip":
      return !bytes.subarray(0, 4096).includes(0); // no NUL bytes
    case "text/vtt":
      return /^\uFEFF?WEBVTT/.test(new TextDecoder().decode(bytes.subarray(0, 16)));
    default:
      return false;
  }
}

async function extractPdf(bytes: Uint8Array, options: ExtractOptions): Promise<ExtractionResult> {
  let text: string[];
  let totalPages: number;
  try {
    // PDF.js may detach the buffer it is given, so pass a copy.
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    ({ text, totalPages } = await extractText(pdf, { mergePages: false }));
    await pdf.loadingTask.destroy();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/password/i.test(message)) throw new ExtractionError("The PDF is password-protected. Upload an unlocked copy.");
    throw new ExtractionError(`Could not read the PDF: ${message}`);
  }
  if (totalPages === 0) throw new ExtractionError("The PDF has no pages.");

  const pages: ExtractedPage[] = text.map((t, i) => ({ number: i + 1, text: cleanPageText(t), source: "text" }));
  const scanned = pages.filter((p) => needsOcr(p.text)).map((p) => p.number as number);
  const warnings: string[] = [];

  if (scanned.length > 0) {
    await options.onProgress?.(`${scanned.length} of ${totalPages} pages have no text layer; running OCR`, {
      pages: compressRanges(scanned),
    });
    // A few text-less pages (blank or picture-only covers, end pages) are normal: without OCR, skip them.
    if (!options.ocr && canSkipTextlessPages(scanned.length, totalPages)) {
      warnings.push(
        `Skipped page(s) ${compressRanges(scanned)}: no readable text (blank or picture-only). Set ANTHROPIC_API_KEY to read such pages with OCR.`,
      );
      return { pages, pageCount: totalPages, ocrPageCount: 0, warnings };
    }
    if (!options.ocr) {
      throw new ExtractionError(
        `${scanned.length} page(s) are scanned images (${compressRanges(scanned)}) and OCR is not configured. Set ANTHROPIC_API_KEY to enable OCR.`,
        "ocr",
      );
    }
    const source = await PDFDocument.load(bytes, { ignoreEncryption: true });
    for (let i = 0; i < scanned.length; i += OCR_BATCH_PAGES) {
      const batch = scanned.slice(i, i + OCR_BATCH_PAGES);
      const subset = await PDFDocument.create();
      const copied = await subset.copyPages(source, batch.map((n) => n - 1));
      for (const page of copied) subset.addPage(page);
      const subsetBytes = await subset.save();

      let results;
      try {
        results = await options.ocr.readPdfPages(subsetBytes, batch, options.language);
      } catch (error) {
        throw new ExtractionError(
          `OCR failed for pages ${compressRanges(batch)}: ${error instanceof Error ? error.message : String(error)}`,
          "ocr",
        );
      }
      for (const result of results) {
        const page = pages[result.page - 1];
        if (page && batch.includes(result.page)) {
          page.text = cleanPageText(result.text);
          page.source = "ocr";
        }
      }
      await options.onProgress?.(`OCR finished for pages ${compressRanges(batch)}`);
    }
    const stillEmpty = scanned.filter((n) => needsOcr(pages[n - 1].text));
    if (stillEmpty.length > 0) {
      warnings.push(`No readable text on page(s) ${compressRanges(stillEmpty)} even after OCR (blank or picture-only pages).`);
    }
  }

  return { pages, pageCount: totalPages, ocrPageCount: scanned.length, warnings };
}

async function extractDocx(bytes: Uint8Array): Promise<ExtractionResult> {
  const mammoth = await import("mammoth");
  let value: string;
  try {
    ({ value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) }));
  } catch (error) {
    throw new ExtractionError(`Could not read the Word document: ${error instanceof Error ? error.message : String(error)}`);
  }
  return {
    pages: [{ number: null, text: cleanPageText(value), source: "text" }],
    pageCount: 0,
    ocrPageCount: 0,
    warnings: ["Word documents have no fixed pages, so chunks have no page references."],
  };
}

function extractPlainText(bytes: Uint8Array, mimeType: string): ExtractionResult {
  const raw = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  // A transcript copied from a video page ("0:00" / text lines) keeps its timestamps.
  if (mimeType === "text/plain" && looksLikeTimestampedTranscript(raw)) return extractTranscript(raw, "timestamped");
  // A form feed marks a page break (e.g. text exported from a PDF).
  const parts = raw.split("\f");
  const paged = parts.length > 1;
  const text = mimeType === "text/markdown" ? stripMarkdown(raw) : raw;
  const pages: ExtractedPage[] = paged
    ? text.split("\f").map((t, i) => ({ number: i + 1, text: cleanPageText(t), source: "text" as const }))
    : [{ number: null, text: cleanPageText(text), source: "text" }];
  return {
    pages,
    pageCount: paged ? pages.length : 0,
    ocrPageCount: 0,
    warnings: paged ? [] : ["Text files have no pages; separate pages with a form-feed character to keep page references."],
  };
}

function stripMarkdown(text: string): string {
  return text
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
}

async function extractImage(bytes: Uint8Array, mimeType: ImageMimeType, options: ExtractOptions): Promise<ExtractionResult> {
  if (!options.ocr) {
    throw new ExtractionError("Images need OCR, which is not configured. Set ANTHROPIC_API_KEY to enable OCR.", "ocr");
  }
  let text: string;
  try {
    text = await options.ocr.readImage(bytes, mimeType, options.language);
  } catch (error) {
    throw new ExtractionError(`OCR failed: ${error instanceof Error ? error.message : String(error)}`, "ocr");
  }
  return { pages: [{ number: 1, text: cleanPageText(text), source: "ocr" }], pageCount: 1, ocrPageCount: 1, warnings: [] };
}

/** [1,2,3,5,7,8] -> "1-3, 5, 7-8" */
export function compressRanges(numbers: number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const ranges: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    while (sorted[i + 1] === sorted[i] + 1) i++;
    ranges.push(start === sorted[i] ? `${start}` : `${start}-${sorted[i]}`);
  }
  return ranges.join(", ");
}

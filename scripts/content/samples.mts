// Builds the sample documents in content/samples into the files an admin would
// upload: text PDFs, a "scanned" PDF (pages with no text layer) and plain text.
// Used by the ingestion tests and by `npm run content:samples`.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";

export const samplesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../content/samples");

export interface SampleEntry {
  source: string;
  format: "pdf" | "scanned-pdf" | "txt";
  gradeId: number;
  subjectCode: string;
  chapter?: { number: number; title: string };
  title: string;
  documentType: string;
  language: "en" | "hi";
}

export interface SampleFile {
  entry: SampleEntry;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  /** Source text of each page (what OCR should return for scanned pages). */
  pageTexts: string[];
}

export async function loadSampleManifest(): Promise<SampleEntry[]> {
  const manifest = JSON.parse(await readFile(path.join(samplesDir, "manifest.json"), "utf8")) as { documents: SampleEntry[] };
  return manifest.documents;
}

export async function readSamplePages(entry: SampleEntry): Promise<string[]> {
  const text = await readFile(path.join(samplesDir, entry.source), "utf8");
  return text.split(/^---page---$/m).map((p) => p.trim());
}

// The standard PDF fonts only cover Latin-1, so map the few symbols the samples use.
const ASCII: Record<string, string> = { "×": "x", "−": "-", "²": "^2", "→": "->", "₂": "2", "₆": "6", "₁": "1", "…": "..." };
const toWinAnsi = (s: string) => s.replace(/[×−²→₂₆₁…]/g, (c) => ASCII[c] ?? "?");

const HEADING = /^(?:Chapter \d+|Contents|\d+\.\d+ .+)$/;
const PAGE = { width: 595, height: 842, margin: 56, size: 11, leading: 15 };

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) > width && line) {
      lines.push(line);
      line = word;
    } else line = candidate;
  }
  if (line) lines.push(line);
  return lines;
}

async function buildPdf(pageTexts: string[], scanned: boolean, variant?: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle("AI Learning Companion sample content");
  // Same text, different bytes: lets tests check duplicate detection by content.
  if (variant) pdf.setSubject(variant);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = PAGE.width - PAGE.margin * 2;
  let pageNumber = 0;

  const newPage = (): { page: PDFPage; y: number } => {
    const page = pdf.addPage([PAGE.width, PAGE.height]);
    pageNumber++;
    if (!scanned) {
      // Running header and footer, which ingestion should strip.
      page.drawText("AI Learning Companion - sample content (not textbook text)", { x: PAGE.margin, y: PAGE.height - 30, size: 8, font: regular, color: rgb(0.4, 0.4, 0.4) });
      page.drawText(String(pageNumber), { x: PAGE.width / 2, y: 24, size: 9, font: regular });
    }
    return { page, y: PAGE.height - PAGE.margin - 10 };
  };

  for (const text of pageTexts) {
    let { page, y } = newPage();
    for (const paragraph of text.split(/\n\s*\n/)) {
      for (const rawLine of paragraph.split("\n")) {
        const isHeading = HEADING.test(rawLine.trim()) || /^[A-Z][a-z]+(?: [A-Za-z]+){0,5}$/.test(rawLine.trim()) && rawLine.trim().length < 50;
        const font = isHeading ? bold : regular;
        const size = isHeading ? PAGE.size + 2 : PAGE.size;
        for (const line of wrap(toWinAnsi(rawLine.trim()), font, size, width)) {
          if (y < PAGE.margin + 20) ({ page, y } = newPage());
          if (scanned) {
            // A "scan": grey bars where text would be, but no text layer at all.
            page.drawRectangle({ x: PAGE.margin, y, width: font.widthOfTextAtSize(line, size), height: size * 0.7, color: rgb(0.75, 0.75, 0.75) });
          } else {
            page.drawText(line, { x: PAGE.margin, y, size, font });
          }
          y -= isHeading ? PAGE.leading + 4 : PAGE.leading;
        }
      }
      y -= PAGE.leading * 0.6;
    }
  }
  return pdf.save();
}

export async function buildSampleFile(
  entry: SampleEntry,
  options: { variant?: string; transform?: (pages: string[]) => string[] } = {},
): Promise<SampleFile> {
  const original = await readSamplePages(entry);
  const pageTexts = options.transform ? options.transform(original) : original;
  const base = entry.source.replace(/\.(md|txt)$/, "");
  if (entry.format === "txt") {
    const bytes = new TextEncoder().encode(pageTexts.join("\n\f\n"));
    return { entry, fileName: `${base}.txt`, mimeType: "text/plain", bytes, pageTexts };
  }
  const bytes = await buildPdf(pageTexts, entry.format === "scanned-pdf", options.variant);
  return { entry, fileName: `${base}.pdf`, mimeType: "application/pdf", bytes, pageTexts };
}

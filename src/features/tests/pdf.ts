// Printable PDFs for the testing buddy: the question paper (with ruled answer
// space) and the parent's answer key. A4, standard fonts, made with pdf-lib.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { PaperQuestion } from "./paper";

export interface PaperMeta {
  title: string;
  childName: string;
  grade: number | null;
  subject: string;
  chapters: string[];
  totalMarks: number;
  minutes: number;
  instructions: string[];
}

const A4 = { w: 595.28, h: 841.89 };
const M = 50; // margin
const LINE_GAP = 24; // space between answer lines
const INK = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.42, 0.42, 0.46);
const RULE = rgb(0.72, 0.74, 0.78);

const SECTION_TITLES: Record<string, string> = {
  A: "Section A: Objective questions (1 mark each)",
  B: "Section B: Short answer questions",
  C: "Section C: Long answer questions (5 marks each)",
};

/** Standard PDF fonts only cover Western characters: swap typographic marks and drop anything else. */
export function pdfSafe(text: string) {
  return text
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/[–—−]/g, "-")
    .replace(/…/g, "...")
    .replace(/[•●]/g, "-")
    .replace(/×/g, "x")
    .replace(/[→]/g, "->")
    .replace(/[   ]/g, " ")
    .replace(/[^\x09\x0A\x0D\x20-\x7E¡-ÿ]/g, "")
    .replace(/[ \t]+/g, " ");
}

function wrap(text: string, font: PDFFont, size: number, width: number) {
  const out: string[] = [];
  for (const paragraph of pdfSafe(text).split(/\n+/)) {
    let line = "";
    for (const word of paragraph.split(" ").filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) line = next;
      else {
        if (line) out.push(line);
        line = word;
      }
    }
    if (line) out.push(line);
  }
  return out.length ? out : [""];
}

class Writer {
  page!: PDFPage;
  y = 0;
  constructor(
    readonly doc: PDFDocument,
    readonly regular: PDFFont,
    readonly bold: PDFFont,
  ) {
    this.newPage();
  }
  newPage() {
    this.page = this.doc.addPage([A4.w, A4.h]);
    this.y = A4.h - M;
  }
  ensure(height: number) {
    if (this.y - height < M + 20) this.newPage();
  }
  text(text: string, opts: { size?: number; font?: PDFFont; x?: number; width?: number; color?: ReturnType<typeof rgb>; gap?: number } = {}) {
    const size = opts.size ?? 11;
    const font = opts.font ?? this.regular;
    const x = opts.x ?? M;
    const lines = wrap(text, font, size, opts.width ?? A4.w - x - M);
    for (const line of lines) {
      this.ensure(size + 4);
      this.page.drawText(line, { x, y: this.y - size, size, font, color: opts.color ?? INK });
      this.y -= size + (opts.gap ?? 4);
    }
  }
  rule(y = this.y, x1 = M, x2 = A4.w - M, color = RULE, thickness = 0.6) {
    this.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness, color });
  }
}

function header(w: Writer, meta: PaperMeta, subtitle: string) {
  // Long titles wrap onto centred lines.
  const size = 15;
  for (const line of wrap(meta.title, w.bold, size, A4.w - 2 * M)) {
    w.page.drawText(line, { x: (A4.w - w.bold.widthOfTextAtSize(line, size)) / 2, y: w.y - size, size, font: w.bold, color: INK });
    w.y -= size + 5;
  }
  w.y -= 3;
  const line2 = pdfSafe([meta.grade ? `Class ${meta.grade}` : "", meta.subject, subtitle].filter(Boolean).join("  |  "));
  w.page.drawText(line2, { x: (A4.w - w.regular.widthOfTextAtSize(line2, 10)) / 2, y: w.y - 10, size: 10, font: w.regular, color: MUTED });
  w.y -= 18;
  w.text(`Chapters: ${meta.chapters.join("; ")}`, { size: 9.5, color: MUTED });
  w.y -= 4;
  const info = `Maximum marks: ${meta.totalMarks}`;
  const time = `Time: ${meta.minutes} minutes`;
  w.page.drawText(info, { x: M, y: w.y - 11, size: 11, font: w.bold, color: INK });
  w.page.drawText(time, { x: A4.w - M - w.bold.widthOfTextAtSize(time, 11), y: w.y - 11, size: 11, font: w.bold, color: INK });
  w.y -= 20;
  w.rule(w.y, M, A4.w - M, INK, 1);
  w.y -= 8;
}

/** The question paper: Q1, its marks, then "Ans:" and ruled lines sized to the marks (plus spare). */
export async function renderQuestionPaper(meta: PaperMeta, questions: PaperQuestion[]) {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(meta.title));
  doc.setAuthor("AI Learning Companion");
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  header(w, meta, "Question paper");

  // Name / date
  w.page.drawText("Name:", { x: M, y: w.y - 12, size: 11, font: w.bold, color: INK });
  w.rule(w.y - 14, M + 40, M + 300, INK, 0.5);
  w.page.drawText("Date:", { x: M + 330, y: w.y - 12, size: 11, font: w.bold, color: INK });
  w.rule(w.y - 14, M + 365, A4.w - M, INK, 0.5);
  w.y -= 28;

  w.text("General instructions:", { font: w.bold, size: 10.5 });
  meta.instructions.forEach((ins, i) => w.text(`${i + 1}. ${ins}`, { size: 10, x: M + 10, color: MUTED, gap: 3 }));
  w.y -= 6;

  const indent = M + 32;
  const textWidth = A4.w - indent - M - 60;
  /** Height a question needs: its text, options and the first lines of answer space. */
  const heightOf = (q: PaperQuestion) => {
    const promptLines = wrap(q.prompt, w.regular, 11, textWidth).length;
    const optionLines = q.type === "mcq" ? Math.ceil(q.options.length / 2) : q.type === "true_false" ? 1 : 0;
    return Math.min(promptLines * 15 + optionLines * 16 + 18 + Math.min(q.answerLines, 14) * LINE_GAP, A4.h - 2 * M - 80);
  };

  let section = "";
  for (const q of questions) {
    if (q.section !== section) {
      section = q.section;
      // Keep the heading on the same page as its first question.
      w.ensure(46 + heightOf(q));
      w.y -= 8;
      w.page.drawRectangle({ x: M, y: w.y - 20, width: A4.w - 2 * M, height: 20, color: rgb(0.93, 0.94, 0.98) });
      w.page.drawText(pdfSafe(SECTION_TITLES[section] ?? `Section ${section}`), { x: M + 8, y: w.y - 14, size: 11, font: w.bold, color: INK });
      w.y -= 30;
    }

    const label = `Q${q.position}:`;
    const marks = `[${q.marks} mark${q.marks === 1 ? "" : "s"}]`;
    w.ensure(heightOf(q));

    w.page.drawText(label, { x: M, y: w.y - 11, size: 11, font: w.bold, color: INK });
    w.page.drawText(marks, { x: A4.w - M - w.regular.widthOfTextAtSize(marks, 9.5), y: w.y - 11, size: 9.5, font: w.regular, color: MUTED });
    w.text(q.prompt, { x: indent, width: textWidth, gap: 4 });

    if (q.type === "mcq") {
      const col = (A4.w - indent - M) / 2;
      q.options.forEach((option, i) => {
        if (i % 2 === 0) w.ensure(16);
        const x = indent + (i % 2) * col;
        const y = w.y - 11;
        w.page.drawText(pdfSafe(`(${"abcd"[i]}) ${option}`).slice(0, 70), { x, y, size: 10.5, font: w.regular, color: INK });
        if (i % 2 === 1 || i === q.options.length - 1) w.y -= 16;
      });
    } else if (q.type === "true_false") {
      w.text("(True / False)", { x: indent, size: 10, color: MUTED });
    }

    // Answer space: "Ans:" then ruled lines.
    w.y -= 4;
    w.ensure(LINE_GAP + 6);
    w.page.drawText("Ans:", { x: indent, y: w.y - 14, size: 11, font: w.bold, color: INK });
    w.rule(w.y - 16, indent + 30);
    w.y -= LINE_GAP;
    for (let i = 1; i < q.answerLines; i++) {
      w.ensure(LINE_GAP);
      w.rule(w.y - 16, indent);
      w.y -= LINE_GAP;
    }
    w.y -= 10;
  }

  footer(doc, w.regular, meta);
  return doc.save();
}

/** The parent's answer key: model answers and marking points. */
export async function renderAnswerKey(meta: PaperMeta, questions: PaperQuestion[]) {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(`${meta.title} - answer key`));
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  header(w, meta, "Answer key (for parents)");
  for (const q of questions) {
    w.ensure(50);
    w.text(`Q${q.position} [${q.marks}]  ${q.prompt}`, { font: w.bold, size: 10.5 });
    if (q.type === "mcq") w.text(q.options.map((o, i) => `(${"abcd"[i]}) ${o}`).join("   "), { size: 9.5, color: MUTED, x: M + 12 });
    w.text(`Answer: ${q.modelAnswer}`, { size: 10, x: M + 12 });
    if (q.rubric.length > 1 || q.marks > 1) {
      q.rubric.forEach((r) => w.text(`- ${r.point}  (${r.marks})`, { size: 9.5, x: M + 20, color: MUTED, gap: 3 }));
    }
    w.y -= 8;
  }
  footer(doc, w.regular, meta);
  return doc.save();
}

function footer(doc: PDFDocument, font: PDFFont, meta: PaperMeta) {
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const text = pdfSafe(`${meta.subject} - ${meta.childName}   |   Page ${i + 1} of ${pages.length}`);
    p.drawText(text, { x: (A4.w - font.widthOfTextAtSize(text, 8.5)) / 2, y: 26, size: 8.5, font, color: MUTED });
  });
}

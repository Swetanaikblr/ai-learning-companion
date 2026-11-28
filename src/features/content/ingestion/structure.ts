import { splitParagraphs } from "./text";
import type { ExtractedPage, OutlineChapter, StructuredBlock } from "./types";

/*
 * Finds the chapter -> topic structure of a document.
 *
 * Chapters come from, in order of preference:
 *   1. explicit headings: "Chapter 3", "CHAPTER 3: Force and Pressure", "C H A P T E R 3",
 *      "Unit IV", "Lesson 2 -", "अध्याय 3", "पाठ 2" (a bare heading takes the next line as its title);
 *   2. section numbering, as in NCERT books that print no "Chapter N" line: the first
 *      "4.1 ..." section starts chapter 4, from a "4 Sorting Materials into Groups" line
 *      or the top of the page when there is one.
 * Titles missing from the body are taken from the table of contents.
 * Topics are numbered sections of the current chapter: "3.2 Photosynthesis".
 *
 * Cross-references in sentences ("in Chapter 3 and also ...", "Chapter 4. Are they ...")
 * are not headings.
 */
const CHAPTER_WORD = /^(?:chapter|unit|lesson|अध्याय|पाठ)\s*[-–—:.]?\s*(\d{1,2}|[IVXL]{1,6})(?![\d.]*\d)(.*)$/iu;
const TOPIC_HEADING = /^(\d{1,2})\.(\d{1,2})(?!\.\d)\s*[.:)\-–]?\s+(.{2,100})$/u;
/** "4 Sorting Materials into Groups": a chapter number followed by its title. */
const NUMBER_TITLE = /^(\d{1,2})\s+(.{2,90})$/u;
/** Table-of-contents entries end with dot leaders or a page number. */
const TOC_ENTRY = /(?:\.{3,}|…|\s\d{1,4})\s*$/;

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50 };
function parseNumber(token: string): number | null {
  if (/^\d+$/.test(token)) return Number(token);
  const upper = token.toUpperCase();
  if (!/^[IVXL]+$/.test(upper)) return null;
  let total = 0;
  for (let i = 0; i < upper.length; i++) {
    const value = ROMAN[upper[i]];
    const next = ROMAN[upper[i + 1]] ?? 0;
    total += value < next ? -value : value;
  }
  return total > 0 && total < 60 ? total : null;
}

/** A plausible heading title: starts with a letter, mostly letters, not a sentence or TOC line. */
function isTitleLike(text: string): boolean {
  const t = text.trim();
  if (TOC_ENTRY.test(t)) return false;
  if (t.length < 2 || t.length > 100) return false;
  if (!/^[\p{L}"'(]/u.test(t)) return false;
  if (/[.;,]$/.test(t) && !/\.\.\.$/.test(t)) return false;
  // Count marks too: Devanagari vowel signs (matras) are \p{M}, not \p{L}.
  const letters = t.match(/[\p{L}\p{M}]/gu)?.length ?? 0;
  return letters / t.replace(/\s/g, "").length > 0.6;
}

/** Stricter, for chapter titles: capitalised (or a caseless script) and not two sentences. */
function isHeadingTitle(text: string): boolean {
  const t = text.trim();
  return isTitleLike(t) && /^[\p{Lu}\p{Lo}"'(]/u.test(t) && !/[.?!।]\s+\S/u.test(t);
}

function tidyTitle(text: string): string {
  const t = text.trim().replace(/[:\-–—]+$/, "").trim();
  // "FORCE AND PRESSURE" -> "Force and Pressure" (only for all-caps Latin titles)
  if (/[A-Z]/.test(t) && t === t.toUpperCase() && !/[ऀ-ॿ]/.test(t)) {
    const small = new Set(["and", "or", "of", "the", "in", "on", "a", "an", "to", "for", "with", "at", "by", "into", "from"]);
    return t
      .toLowerCase()
      .split(/\s+/)
      .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(" ");
  }
  return t;
}

/** "C H A P T E R 14" -> "CHAPTER 14" (letter-spaced headings in designed PDFs). */
function unspace(line: string): string {
  return line.replace(/\b(?:\p{Lu} ){3,}\p{Lu}\b/gu, (m) => m.replace(/ /g, ""));
}

const stripTocTail = (t: string) => t.replace(/(?:\s*\.{3,}\s*|\s*…\s*|\s+)\d{1,4}\s*$/, "").replace(/\.{3,}\s*$/, "").trim();

export interface StructureOptions {
  /** Set when the admin uploaded this file for one chapter: everything belongs to it. */
  fixedChapter?: { number: number; title: string } | null;
  fixedTopic?: { number: number; title: string } | null;
}

export interface StructureResult {
  blocks: StructuredBlock[];
  outline: OutlineChapter[];
  warnings: string[];
}

interface Line {
  text: string;
  page: number | null;
  /** Index of the first line of this line's page. */
  pageStart: number;
  /** Index of the first line of the previous page (or 0). */
  prevPageStart: number;
}

type Event =
  | { kind: "chapter"; number: number; title: string; inferred: boolean; label: string }
  | { kind: "topic"; number: number; title: string; label: string }
  | { kind: "marker"; label: string };

export function detectStructure(pages: ExtractedPage[], options: StructureOptions = {}): StructureResult {
  const fixedChapter = options.fixedChapter ?? null;
  const fixedTopic = options.fixedTopic ?? null;
  const warnings: string[] = [];

  // Flatten pages into lines, remembering page boundaries.
  const lines: Line[] = [];
  let prevStart = 0;
  for (const page of pages) {
    const start = lines.length;
    for (const raw of page.text.split("\n")) lines.push({ text: unspace(raw.trim()), page: page.number, pageStart: start, prevPageStart: prevStart });
    prevStart = start;
  }
  const nextNonEmpty = (i: number) => {
    for (let j = i + 1; j < lines.length && j <= i + 3; j++) if (lines[j].text) return j;
    return -1;
  };

  // ---------------------------------------------------------------------------
  // Pass 1: headings, table of contents, inferred chapter starts.
  // ---------------------------------------------------------------------------
  const events = new Map<number, Event>();
  const consumed = new Set<number>(); // title lines folded into a heading
  const tocTitles = new Map<number, string>();
  const foreignChapters = new Set<number>();
  let current: number | null = fixedChapter?.number ?? null;
  let lastBoundary = -1;

  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].text;
    if (!text || consumed.has(i)) continue;

    // Explicit chapter heading (or a table-of-contents entry, or a cross-reference).
    const m = text.length <= 120 ? CHAPTER_WORD.exec(text) : null;
    const chapterNumber = m ? parseNumber(m[1]) : null;
    if (m && chapterNumber !== null) {
      const rest = m[2];
      const titled = /^\s*[-–—:.)]?\s+(\S.*)$|^\s*[-–—:)]\s*(\S.*)$/u.exec(rest);
      const inlineTitle = (titled?.[1] ?? titled?.[2] ?? "").trim();
      let heading: { title: string; titleLine: number | null } | null = null;

      if (inlineTitle) {
        if (TOC_ENTRY.test(inlineTitle) && isTitleLike(stripTocTail(inlineTitle))) {
          tocTitles.set(chapterNumber, stripTocTail(inlineTitle));
          continue;
        }
        if (isHeadingTitle(inlineTitle)) heading = { title: inlineTitle, titleLine: null };
      } else if (rest.trim() === "" || /^\s*[:\-–—]\s*$/.test(rest)) {
        const j = nextNonEmpty(i);
        const next = j >= 0 ? lines[j].text : "";
        if (next && TOC_ENTRY.test(next) && isTitleLike(stripTocTail(next))) {
          tocTitles.set(chapterNumber, stripTocTail(next));
          consumed.add(j);
          continue;
        }
        heading = next && isHeadingTitle(next) && !TOPIC_HEADING.test(next) ? { title: next, titleLine: j } : { title: "", titleLine: null };
      }
      // Anything else ("Chapter 5 in which…", "Chapter 4. Are…", "Chapter 2, when…") is prose.

      if (heading) {
        if (heading.titleLine !== null) consumed.add(heading.titleLine);
        const label = heading.title ? `Chapter ${chapterNumber}: ${tidyTitle(heading.title)}` : `Chapter ${chapterNumber}`;
        if (fixedChapter) {
          if (chapterNumber !== fixedChapter.number) foreignChapters.add(chapterNumber);
          events.set(i, { kind: "marker", label });
        } else {
          events.set(i, { kind: "chapter", number: chapterNumber, title: heading.title, inferred: false, label });
          current = chapterNumber;
        }
        lastBoundary = i;
        continue;
      }
    }

    // Numbered section: a topic of the current chapter, or the first section of the next one.
    const t = fixedTopic ? null : TOPIC_HEADING.exec(text);
    if (t) {
      const [, chapterPart, topicPart, rawTitle] = t;
      const cn = Number(chapterPart);
      const tn = Number(topicPart);
      let title = rawTitle.trim();
      if (!isTitleLike(title) || !/^[\p{Lu}\p{Lo}"'(]/u.test(title)) continue;

      const startsNextChapter = !fixedChapter && cn !== current && tn === 1 && (current === null ? cn <= 30 : cn > current && cn <= current + 2);
      if (cn !== current && !startsNextChapter) continue;

      // Join an all-caps title that wraps onto the next line ("1.3 PLANT PARTS AND ANIMAL" / "PRODUCTS AS FOOD").
      const j = i + 1;
      if (j < lines.length && /^[A-Z][A-Z0-9 ,:'’()&-]*$/.test(title) && /^[A-Z][A-Z0-9 ,:'’()&?-]{1,40}$/.test(lines[j].text) && !TOPIC_HEADING.test(lines[j].text) && !CHAPTER_WORD.test(lines[j].text)) {
        title = `${title} ${lines[j].text}`;
        consumed.add(j);
      }

      if (startsNextChapter) {
        // Where does the chapter begin? A "N Title" line just before, else the top of this page.
        let start = i;
        let chapterTitle = "";
        const { pageStart, prevPageStart } = lines[i];
        for (let k = i - 1; k > lastBoundary && k >= prevPageStart; k--) {
          const nt = NUMBER_TITLE.exec(lines[k].text);
          if (nt && Number(nt[1]) === cn && isHeadingTitle(nt[2])) {
            start = k;
            chapterTitle = nt[2];
            break;
          }
        }
        if (start === i && lastBoundary < pageStart) start = pageStart;
        if (!events.has(start) || events.get(start)?.kind === "marker") {
          events.set(start, { kind: "chapter", number: cn, title: chapterTitle, inferred: true, label: "" });
        }
        current = cn;
      }
      events.set(i, { kind: "topic", number: tn, title, label: `${cn}.${tn} ${tidyTitle(title)}` });
      lastBoundary = i;
    }
  }

  // Resolve chapter titles (body, then table of contents) and labels. A body title that is
  // the start of the contents title was wrapped onto a second line, so the full one wins.
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  for (const event of events.values()) {
    if (event.kind !== "chapter") continue;
    const toc = tocTitles.get(event.number) ?? "";
    const body = event.title;
    const useToc = toc && (!body || (norm(toc).startsWith(norm(body)) && norm(toc).length > norm(body).length));
    event.title = tidyTitle(useToc ? toc : body);
    event.label = event.title ? `Chapter ${event.number}: ${event.title}` : `Chapter ${event.number}`;
  }

  // ---------------------------------------------------------------------------
  // Pass 2: assign every paragraph to its chapter and topic.
  // ---------------------------------------------------------------------------
  const outline = new Map<number, OutlineChapter>();
  const blocks: StructuredBlock[] = [];
  let chapter: { number: number; title: string } | null = fixedChapter;
  let topic: { number: number; title: string } | null = fixedTopic;

  const ensureChapter = (c: { number: number; title: string }) => {
    const existing = outline.get(c.number);
    if (!existing) outline.set(c.number, { number: c.number, title: c.title, topics: [] });
    else if (!existing.title && c.title) existing.title = c.title;
    return outline.get(c.number)!;
  };
  if (fixedChapter) ensureChapter(fixedChapter);
  if (fixedChapter && fixedTopic) ensureChapter(fixedChapter).topics.push({ ...fixedTopic });

  const pushBlock = (text: string, page: number | null, isHeading: boolean) =>
    blocks.push({
      text,
      page,
      chapterNumber: chapter?.number ?? null,
      chapterTitle: chapter?.title ?? null,
      topicNumber: topic?.number ?? null,
      topicTitle: topic?.title ?? null,
      isHeading,
    });

  let buffer: string[] = [];
  let bufferPage: number | null = null;
  const flush = () => {
    if (buffer.some((l) => l)) for (const paragraph of splitParagraphs(buffer.join("\n"))) pushBlock(paragraph, bufferPage, false);
    buffer = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.page !== bufferPage || i === line.pageStart) {
      flush();
      bufferPage = line.page;
    }
    const event = events.get(i);
    if (event) {
      flush();
      if (event.kind === "chapter") {
        chapter = { number: event.number, title: event.title };
        if (!fixedTopic) topic = null;
        ensureChapter(chapter);
        // An inferred start at the top of a page is not itself a heading line: keep that line as text.
        if (event.inferred && !NUMBER_TITLE.test(line.text)) {
          pushBlock(event.label, line.page, true);
          buffer.push(line.text);
          continue;
        }
      } else if (event.kind === "topic" && chapter) {
        topic = { number: event.number, title: tidyTitle(event.title) };
        const entry = ensureChapter(chapter);
        if (!entry.topics.some((x) => x.number === topic!.number)) entry.topics.push({ ...topic });
      }
      pushBlock(event.label || line.text, line.page, true);
      continue;
    }
    if (consumed.has(i)) continue;
    buffer.push(line.text);
  }
  flush();

  if (foreignChapters.size > 0) {
    warnings.push(
      `The file mentions other chapter heading(s) (${[...foreignChapters].join(", ")}) but was uploaded for chapter ${fixedChapter?.number}; all content was kept under chapter ${fixedChapter?.number}.`,
    );
  }
  if (!fixedChapter && outline.size === 0) {
    warnings.push("No chapter headings were found; content is stored at subject level without chapter references.");
  }
  const untitled = [...outline.values()].filter((c) => !c.title).map((c) => c.number);
  if (untitled.length > 0) {
    warnings.push(`No title was found for chapter(s) ${untitled.join(", ")}; existing curriculum titles are used, or "Chapter N".`);
  }

  const sorted = [...outline.values()]
    .sort((a, b) => a.number - b.number)
    .map((c) => ({ ...c, topics: [...c.topics].sort((a, b) => a.number - b.number) }));
  return { blocks, outline: sorted, warnings };
}

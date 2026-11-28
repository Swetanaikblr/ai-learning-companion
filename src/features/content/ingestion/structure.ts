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
/** "Heat4", "Nutrition in Animals2": a chapter title with its number glued on (designed chapter openers). */
const TITLE_NUMBER = /^(\p{L}.{0,88}?)\s?(\d{1,2})$/u;
/** Table-of-contents entries end with dot leaders or a page number. */
const TOC_ENTRY = /(?:\.{3,}|…|\s\d{1,4})\s*$/;
/** A page listing this many chapter headings is a table of contents, not chapter starts. */
const TOC_PAGE_HEADINGS = 3;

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
/** Contents-page titles, also when the page number is glued to the next word ("Wastewater Story 220INDEX"). */
const tocTitle = (t: string) => stripTocTail(t.replace(/\s+\d{1,4}\p{Lu}+$/u, ""));
const normTitle = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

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
  /** The line is on a table-of-contents page. */
  toc: boolean;
}

type Event =
  | { kind: "chapter"; number: number; title: string; inferred: boolean; label: string; titleLine?: boolean }
  | { kind: "topic"; number: number; title: string; label: string; opensChapter?: { number: number; title: string } }
  | { kind: "marker"; label: string };

export function detectStructure(pages: ExtractedPage[], options: StructureOptions = {}): StructureResult {
  const fixedChapter = options.fixedChapter ?? null;
  const fixedTopic = options.fixedTopic ?? null;
  const warnings: string[] = [];

  // Flatten pages into lines, remembering page boundaries.
  const lines: Line[] = [];
  let prevStart = 0;
  let previousWasToc = false;
  for (const page of pages) {
    const start = lines.length;
    const texts = page.text.split("\n").map((raw) => unspace(raw.trim()));
    const headings = texts.filter((t) => t.length <= 120 && CHAPTER_WORD.test(t)).length;
    // Many chapter headings on one page, or the last few on the page after the contents started.
    const toc: boolean = headings >= TOC_PAGE_HEADINGS || (previousWasToc && headings > 0);
    previousWasToc = toc;
    for (const text of texts) lines.push({ text, page: page.number, pageStart: start, prevPageStart: prevStart, toc });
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
    if (m && chapterNumber !== null && lines[i].toc) {
      // Contents page: remember the title, never start a chapter here.
      const inline = m[2].replace(/^\s*[-–—:.)]\s*/, "").trim();
      const j = inline ? -1 : nextNonEmpty(i);
      const title = tocTitle(inline || (j >= 0 ? lines[j].text : ""));
      if (title && isTitleLike(title) && !CHAPTER_WORD.test(title)) {
        tocTitles.set(chapterNumber, title);
        if (j >= 0) consumed.add(j);
      }
      continue;
    }
    // Chapters only move forward: "Chapter 3" after chapter 5 is a cross-reference.
    const backwards = !fixedChapter && current !== null && chapterNumber !== null && chapterNumber <= current;
    if (m && chapterNumber !== null && !backwards) {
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
      // Drop a figure caption glued onto the heading ("Food from AnimalsFig. 1.10 (a) : …").
      let title = rawTitle.trim().replace(/(?<=\p{Ll})(?:Fig\.|Figure|Table)\s.*$/u, "").trim();
      if (!isTitleLike(title) || !/^[\p{Lu}\p{Lo}"'(]/u.test(title) || /^\(\s*\p{Ll}/u.test(title)) continue;

      // Usually the "N.1" section; "N.2"/"N.3" also start the next chapter when N.1 was not recognised.
      const startsNextChapter =
        !fixedChapter &&
        cn !== current &&
        (current === null ? cn <= 30 && tn === 1 : (cn === current + 1 && tn <= 3) || (cn === current + 2 && tn === 1));
      if (cn !== current && !startsNextChapter) continue;

      // Join an all-caps title that wraps onto the next line ("1.3 PLANT PARTS AND ANIMAL" / "PRODUCTS AS FOOD").
      const j = i + 1;
      const next = j < lines.length ? lines[j].text : "";
      const allCapsWrap = /^[A-Z][A-Z0-9 ,:'’()&-]*$/.test(title) && /^[A-Z][A-Z0-9 ,:'’()&?-]{1,40}$/.test(next);
      // Or a short capitalised continuation ("1.2 Basic Practices of Crop" / "Production", "Where do Microorganisms" / "Live?").
      // Only when the title looks unfinished (ends with a small word), or the rest is one word or a question;
      // otherwise the next line is a sub-heading ("Parts of the Cell" / "Cell Membrane").
      const shortWrap =
        title !== title.toUpperCase() &&
        next.length <= 35 &&
        next.split(/\s+/).length <= 4 &&
        /^\p{Lu}[\p{L}\-’' ]*\??$/u.test(next) &&
        !/^(?:Activity|Fig|Figure|Table|Exercises?|Keywords?)\b/i.test(next) &&
        (/\b(?:of|and|or|by|a|an|the|in|to|for|with|on|from|through|do|does|are|is|its|as|at|into)$/i.test(title) ||
          !/\s/.test(next) ||
          next.endsWith("?"));
      if (next && (allCapsWrap || shortWrap) && !TOPIC_HEADING.test(next) && !CHAPTER_WORD.test(next)) {
        title = `${title} ${next}`;
        consumed.add(j);
      }

      if (startsNextChapter) {
        // Where does the chapter begin? A "N Title" line just before, else the top of this page.
        let start = i;
        let chapterTitle = "";
        let titleLine = false;
        const { pageStart, prevPageStart } = lines[i];
        const toc = tocTitles.get(cn);
        for (let k = i - 1; k > lastBoundary && k >= prevPageStart; k--) {
          // The contents title on its own line, possibly drawn twice ("SOUNDSOUND").
          const own = lines[k].text;
          const half = own.length % 2 === 0 && own.slice(0, own.length / 2) === own.slice(own.length / 2) ? own.slice(0, own.length / 2) : own;
          if (toc && normTitle(half) === normTitle(toc)) {
            start = k;
            chapterTitle = toc;
            titleLine = true;
            break;
          }
          const nt = NUMBER_TITLE.exec(lines[k].text);
          if (nt && Number(nt[1]) === cn && isHeadingTitle(nt[2])) {
            start = k;
            chapterTitle = nt[2];
            titleLine = true;
            break;
          }
          // "Heat4": accepted when it matches the contents title, or is glued (no space) without contents.
          const tn2 = TITLE_NUMBER.exec(lines[k].text);
          if (tn2 && Number(tn2[2]) === cn && isHeadingTitle(tn2[1])) {
            const matchesToc = toc
              ? normTitle(toc).startsWith(normTitle(tn2[1])) || normTitle(tn2[1]).startsWith(normTitle(toc))
              : !/\s\d{1,2}$/.test(lines[k].text);
            if (matchesToc) {
              start = k;
              chapterTitle = tn2[1];
              titleLine = true;
              break;
            }
          }
        }
        if (start === i && lastBoundary < pageStart) start = pageStart;
        current = cn;
        if (start === i) {
          // The section heading is the first line of the chapter: the topic event opens the chapter too.
          events.set(i, { kind: "topic", number: tn, title, label: `${cn}.${tn} ${tidyTitle(title)}`, opensChapter: { number: cn, title: chapterTitle } });
          lastBoundary = i;
          continue;
        }
        if (!events.has(start) || events.get(start)?.kind === "marker") {
          events.set(start, { kind: "chapter", number: cn, title: chapterTitle, inferred: true, label: "", titleLine });
        }
      }
      events.set(i, { kind: "topic", number: tn, title, label: `${cn}.${tn} ${tidyTitle(title)}` });
      lastBoundary = i;
    }
  }

  // Resolve chapter titles (body, then table of contents) and labels. A body title that is
  // the start of the contents title was wrapped onto a second line, so the full one wins.
  const norm = normTitle;
  for (const event of events.values()) {
    if (event.kind === "topic" && event.opensChapter) {
      const toc = tocTitles.get(event.opensChapter.number) ?? "";
      event.opensChapter.title = tidyTitle(event.opensChapter.title || toc);
      continue;
    }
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
        if (event.inferred && !event.titleLine) {
          pushBlock(event.label, line.page, true);
          buffer.push(line.text);
          continue;
        }
      } else if (event.kind === "topic" && event.opensChapter) {
        chapter = { ...event.opensChapter };
        ensureChapter(chapter);
        pushBlock(chapter.title ? `Chapter ${chapter.number}: ${chapter.title}` : `Chapter ${chapter.number}`, line.page, true);
      }
      if (event.kind === "topic" && chapter) {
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

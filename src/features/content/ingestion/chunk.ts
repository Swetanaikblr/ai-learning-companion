import { estimateTokens, sha256Hex, splitSentences } from "./text";
import type { ChunkDraft, ExtractedPage, StructuredBlock } from "./types";

export interface ChunkOptions {
  /** Aim for chunks around this size (tokens). */
  targetTokens: number;
  /** Never exceed this size. */
  maxTokens: number;
  /** Text repeated from the end of the previous chunk in the same section. */
  overlapTokens: number;
  /** A smaller final piece is merged into the previous chunk of its section. */
  minTokens: number;
}

export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = { targetTokens: 400, maxTokens: 600, overlapTokens: 60, minTokens: 80 };

interface Unit {
  text: string;
  page: number | null;
  tokens: number;
}

interface Section {
  chapterNumber: number | null;
  chapterTitle: string | null;
  topicNumber: number | null;
  topicTitle: string | null;
  units: Unit[];
}

function sectionHeading(s: Section): string | null {
  const parts: string[] = [];
  if (s.chapterNumber !== null) parts.push(s.chapterTitle ? `Chapter ${s.chapterNumber}: ${s.chapterTitle}` : `Chapter ${s.chapterNumber}`);
  if (s.topicNumber !== null) parts.push(`${s.chapterNumber}.${s.topicNumber} ${s.topicTitle ?? ""}`.trim());
  return parts.length ? parts.join(" › ") : null;
}

/** Breaks one paragraph into units no larger than maxTokens. */
function toUnits(text: string, page: number | null, maxTokens: number): Unit[] {
  const tokens = estimateTokens(text);
  if (tokens <= maxTokens) return [{ text, page, tokens }];
  const units: Unit[] = [];
  let current = "";
  for (const sentence of splitSentences(text)) {
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (current && estimateTokens(candidate) > maxTokens) {
      units.push({ text: current, page, tokens: estimateTokens(current) });
      current = sentence;
    } else {
      current = candidate;
    }
    // A single enormous "sentence" (tables, run-on OCR) is cut by characters.
    while (estimateTokens(current) > maxTokens) {
      const cut = Math.floor(current.length * (maxTokens / estimateTokens(current)) * 0.95);
      const at = current.lastIndexOf(" ", cut) > cut / 2 ? current.lastIndexOf(" ", cut) : cut;
      units.push({ text: current.slice(0, at).trim(), page, tokens: estimateTokens(current.slice(0, at)) });
      current = current.slice(at).trim();
    }
  }
  if (current) units.push({ text: current, page, tokens: estimateTokens(current) });
  return units;
}

/**
 * Groups structured blocks into retrieval chunks. Chunks never cross a chapter
 * or topic boundary, so every chunk has exactly one chapter/topic reference,
 * and keep the page range of the text they contain.
 */
export function buildChunks(
  blocks: StructuredBlock[],
  pages: ExtractedPage[],
  options: ChunkOptions = DEFAULT_CHUNK_OPTIONS,
): ChunkDraft[] {
  const sourceByPage = new Map(pages.map((p) => [p.number, p.source]));

  // 1. Consecutive blocks with the same chapter/topic form a section.
  const sections: Section[] = [];
  for (const block of blocks) {
    let section = sections.at(-1);
    if (!section || section.chapterNumber !== block.chapterNumber || section.topicNumber !== block.topicNumber) {
      section = {
        chapterNumber: block.chapterNumber,
        chapterTitle: block.chapterTitle,
        topicNumber: block.topicNumber,
        topicTitle: block.topicTitle,
        units: [],
      };
      sections.push(section);
    }
    if (!block.isHeading) section.units.push(...toUnits(block.text, block.page, options.maxTokens));
  }

  // 2. Pack each section's units into chunks.
  const drafts: Omit<ChunkDraft, "index">[] = [];
  for (const section of sections) {
    if (section.units.length === 0) continue;
    const heading = sectionHeading(section);
    const sectionChunks: Unit[][] = [];
    let current: Unit[] = [];
    let currentTokens = 0;

    for (const unit of section.units) {
      if (current.length > 0 && currentTokens + unit.tokens > options.targetTokens) {
        sectionChunks.push(current);
        // Overlap: carry the tail of the previous chunk (whole units, then sentences).
        const overlap: Unit[] = [];
        let overlapTokens = 0;
        for (let i = current.length - 1; i >= 0 && overlapTokens < options.overlapTokens; i--) {
          const prev = current[i];
          if (overlapTokens + prev.tokens <= options.overlapTokens) {
            overlap.unshift(prev);
            overlapTokens += prev.tokens;
          } else {
            const lastSentence = splitSentences(prev.text).at(-1);
            if (lastSentence && estimateTokens(lastSentence) <= options.overlapTokens - overlapTokens) {
              overlap.unshift({ text: lastSentence, page: prev.page, tokens: estimateTokens(lastSentence) });
              overlapTokens += estimateTokens(lastSentence);
            }
            break;
          }
        }
        current = overlapTokens + unit.tokens <= options.maxTokens ? overlap : [];
        currentTokens = current.reduce((n, u) => n + u.tokens, 0);
      }
      current.push(unit);
      currentTokens += unit.tokens;
    }
    if (current.length > 0) {
      const tokens = current.reduce((n, u) => n + u.tokens, 0);
      const previous = sectionChunks.at(-1);
      const previousTokens = previous?.reduce((n, u) => n + u.tokens, 0) ?? 0;
      // Merge a small tail into the previous chunk (dropping its overlap copy).
      if (previous && tokens < options.minTokens) {
        const fresh = current.filter((u) => !previous.includes(u) && !previous.some((p) => p.text.endsWith(u.text)));
        const freshTokens = fresh.reduce((n, u) => n + u.tokens, 0);
        if (previousTokens + freshTokens <= options.maxTokens) previous.push(...fresh);
        else sectionChunks.push(current);
      } else {
        sectionChunks.push(current);
      }
    }

    for (const units of sectionChunks) {
      const content = units.map((u) => u.text).join("\n\n");
      const pageNumbers = units.map((u) => u.page).filter((p): p is number => p !== null);
      const sources = new Set(units.map((u) => sourceByPage.get(u.page) ?? "text"));
      drafts.push({
        content,
        heading,
        pageStart: pageNumbers.length ? Math.min(...pageNumbers) : null,
        pageEnd: pageNumbers.length ? Math.max(...pageNumbers) : null,
        chapterNumber: section.chapterNumber,
        topicNumber: section.topicNumber,
        tokenCount: estimateTokens(content),
        contentSha256: sha256Hex(content),
        source: sources.size > 1 ? "mixed" : sources.has("ocr") ? "ocr" : "text",
      });
    }
  }

  // 3. Drop exact repeats (e.g. a summary box printed twice) and number the rest.
  const seen = new Set<string>();
  return drafts
    .filter((d) => {
      if (seen.has(d.contentSha256)) return false;
      seen.add(d.contentSha256);
      return true;
    })
    .map((d, index) => ({ ...d, index }));
}

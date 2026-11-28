import { createHash } from "node:crypto";
import type { ExtractedPage } from "./types";

export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

const DEVANAGARI = /[ऀ-ॿ]/g;

/**
 * Rough token estimate without a tokenizer: ~4 characters per token for
 * English, ~2.5 for Devanagari (Hindi). Only used to size chunks.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const devanagari = text.match(DEVANAGARI)?.length ?? 0;
  const other = text.length - devanagari;
  return Math.max(1, Math.ceil(other / 4 + devanagari / 2.5));
}

/** Cleans one page of extracted text while keeping paragraph breaks. */
export function cleanPageText(raw: string): string {
  return (
    raw
      .normalize("NFC")
      .replace(/\r\n?/g, "\n")
      .replace(/[  -   　]/g, " ")
      .replace(/[­​﻿]/g, "") // soft hyphen, zero-width space, BOM (keep ZWJ/ZWNJ for Indic scripts)
      .replace(/\t/g, " ")
      // Join words hyphenated across a line break: "photo-\nsynthesis" -> "photosynthesis".
      .replace(/([A-Za-z])-\n([a-z])/g, "$1$2")
      .replace(/[ ]{2,}/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/** Lines that are only a page number ("12", "- 12 -", "Page 12", "12 | Science"). */
const PAGE_NUMBER_LINE = /^(?:page\s*)?[-–—]?\s*\d{1,4}\s*[-–—]?$|^\d{1,4}\s*[|•·]\s*.{0,40}$|^.{0,40}\s*[|•·]\s*\d{1,4}$/i;

/**
 * Removes running headers/footers: short lines at the top or bottom of a page
 * that repeat on every page (2-4 pages) or on at least 40% of pages (5+), such
 * as the book title or "Reprint 2025-26", plus bare page numbers.
 */
export function stripRunningHeaders(pages: ExtractedPage[]): { pages: ExtractedPage[]; removed: string[] } {
  const lineKey = (line: string) => line.trim().toLowerCase().replace(/\d+/g, "#");
  const counts = new Map<string, number>();
  if (pages.length >= 2) {
    for (const page of pages) {
      const lines = page.text.split("\n").map((l) => l.trim()).filter(Boolean);
      // Only the first and last two lines of a page can be headers/footers.
      // Sentences (ending in . ! ? or ।) are body text even if they repeat.
      const edges = new Set([...lines.slice(0, 2), ...lines.slice(-2)].filter((l) => l.length <= 80 && !/[.!?।]$/.test(l)).map(lineKey));
      for (const key of edges) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const threshold = pages.length >= 5 ? Math.ceil(pages.length * 0.4) : pages.length;
  const repeated = new Set([...counts].filter(([, n]) => n >= threshold).map(([key]) => key));

  const removed = new Set<string>();
  const cleaned = pages.map((page) => {
    const lines = page.text.split("\n");
    const lastIndex = lines.length - 1;
    const kept = lines.filter((line, i) => {
      const trimmed = line.trim();
      if (!trimmed) return true;
      const atEdge = i <= 1 || i >= lastIndex - 1;
      if (atEdge && (repeated.has(lineKey(trimmed)) || PAGE_NUMBER_LINE.test(trimmed))) {
        removed.add(trimmed.replace(/\d+/g, "#"));
        return false;
      }
      return true;
    });
    return { ...page, text: kept.join("\n").replace(/\n{3,}/g, "\n\n").trim() };
  });
  return { pages: cleaned, removed: [...removed] };
}

/**
 * True when a page has too little real text to be a text-layer page, i.e. it is
 * probably a scan (or a picture-only page) and needs OCR.
 */
export function needsOcr(text: string): boolean {
  const letters = text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  return letters < 40;
}

/** Splits text into paragraphs, re-flowing hard line wraps inside a paragraph. */
export function splitParagraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .flatMap((block) => {
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      // Keep list items and short heading-like lines on their own.
      const out: string[] = [];
      let current = "";
      for (const line of lines) {
        const startsNewItem = /^(?:[-•*▪●]|\(?[a-z0-9ivx]{1,4}[.)])\s+/i.test(line);
        const looksLikeHeading = line.length <= 80 && !/[.,;:!?।]$/.test(line) && /^[\p{Lu}\dऀ-ॿ]/u.test(line);
        // A wrapped PDF line often starts with a capital, so only break after a finished sentence.
        if (current && (startsNewItem || (/[.!?।:]$/.test(current) && looksLikeHeading))) {
          out.push(current);
          current = line;
        } else {
          current = current ? `${current} ${line}` : line;
        }
      }
      if (current) out.push(current);
      return out;
    })
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Splits an over-long paragraph at sentence boundaries. */
export function splitSentences(paragraph: string): string[] {
  const parts = paragraph.match(/[^.!?।]+(?:[.!?।]+["')\]]*\s*|$)/g);
  return (parts ?? [paragraph]).map((s) => s.trim()).filter(Boolean);
}

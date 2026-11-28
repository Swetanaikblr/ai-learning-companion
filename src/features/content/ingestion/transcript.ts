// Video transcripts: subtitle files (.vtt, .srt) and transcripts copied from a
// video page ("0:00 / text" lines, as in YouTube's "Show transcript" panel).
// Cues are grouped into ~1-minute segments that play the role of pages, each
// remembering the second it starts at, so answers can link to that moment.

import type { ExtractedPage, ExtractionResult } from "./types";

export interface Cue {
  start: number;
  end: number;
  text: string;
}

/** Seconds per segment: long enough for whole explanations, short enough for useful links. */
export const SEGMENT_SECONDS = 60;

const TIMESTAMP = /(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/;
const CUE_TIMING = new RegExp(`^${TIMESTAMP.source}\\s*-->\\s*${TIMESTAMP.source}`);
/** A line that is only a timestamp ("1:23", "01:02:03"). */
const BARE_TIMESTAMP = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/;

function seconds(h: string | undefined, m: string, s: string, ms?: string) {
  return Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + (ms ? Number(ms.padEnd(3, "0")) / 1000 : 0);
}

/** Removes markup and sound labels: "<v Ana>", "<00:01.000>", "[Music]", "(applause)". */
function cleanCueText(text: string) {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\[(?:music|applause|laughter|noise|silence|sound|inaudible)[^\]]*\]/gi, "")
    .replace(/\((?:music|applause|laughter)[^)]*\)/gi, "")
    .replace(/♪+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Parses WebVTT or SRT. */
export function parseSubtitles(raw: string): Cue[] {
  const lines = raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n");
  const cues: Cue[] = [];
  let current: Cue | null = null;
  let skipBlock = false;
  for (const line of lines) {
    const trimmed = line.trim();
    const timing = CUE_TIMING.exec(trimmed);
    if (timing) {
      if (current?.text) cues.push(current);
      const [, h1, m1, s1, ms1, h2, m2, s2, ms2] = timing;
      current = { start: seconds(h1, m1, s1, ms1), end: seconds(h2, m2, s2, ms2), text: "" };
      skipBlock = false;
      continue;
    }
    if (!trimmed) {
      if (current?.text) cues.push(current);
      current = null;
      continue;
    }
    // VTT header and metadata blocks.
    if (/^(?:WEBVTT|NOTE|STYLE|REGION)\b/.test(trimmed)) {
      skipBlock = true;
      continue;
    }
    if (skipBlock || !current) continue; // cue numbers (SRT) and identifiers (VTT) come before the timing
    const text = cleanCueText(trimmed);
    if (text) current.text = current.text ? `${current.text} ${text}` : text;
  }
  if (current?.text) cues.push(current);
  return dedupeRollingCaptions(cues);
}

/** Parses "0:00 / text / 0:05 / text…" (or "0:00 text" on one line), as copied from a video page. */
export function parseTimestampedTranscript(raw: string): Cue[] {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean);
  const cues: Cue[] = [];
  for (const line of lines) {
    const bare = BARE_TIMESTAMP.exec(line);
    const inline = bare ? null : /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s+(.+)$/.exec(line);
    if (bare || inline) {
      const [, h, m, s] = (bare ?? inline)!;
      const start = seconds(h, m, s);
      if (cues.length && cues.at(-1)!.end < start) cues.at(-1)!.end = start;
      cues.push({ start, end: start, text: inline ? cleanCueText(inline[4]) : "" });
    } else if (cues.length) {
      const text = cleanCueText(line);
      if (text) cues.at(-1)!.text = cues.at(-1)!.text ? `${cues.at(-1)!.text} ${text}` : text;
    }
  }
  return cues.filter((c) => c.text);
}

/** True for text that is mostly a timestamped transcript rather than prose. */
export function looksLikeTimestampedTranscript(raw: string) {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const stamped = lines.filter((l) => BARE_TIMESTAMP.test(l) || /^(?:\d{1,2}:)?\d{1,2}:\d{2}\s+\S/.test(l)).length;
  return stamped >= 5 && stamped / lines.length >= 0.2;
}

/**
 * Auto-generated captions often repeat the previous line at the start of the
 * next cue ("the force of / the force of friction acts"). Keeps only the new words.
 */
function dedupeRollingCaptions(cues: Cue[]): Cue[] {
  const out: Cue[] = [];
  for (const cue of cues) {
    const prev = out.at(-1);
    if (prev && cue.text === prev.text) {
      prev.end = Math.max(prev.end, cue.end);
      continue;
    }
    if (prev && cue.text.startsWith(prev.text) && cue.text.length > prev.text.length) {
      const rest = cue.text.slice(prev.text.length).trim();
      if (rest) out.push({ ...cue, text: rest });
      continue;
    }
    out.push({ ...cue });
  }
  return out;
}

/** Groups cues into ~1-minute segments, each a "page" that knows when it starts. */
export function cuesToPages(cues: Cue[], segmentSeconds = SEGMENT_SECONDS): ExtractedPage[] {
  const pages: ExtractedPage[] = [];
  let bucket: Cue[] = [];
  const flush = () => {
    if (!bucket.length) return;
    // Sentences may run across cues, so join with spaces; a long pause starts a new paragraph.
    let text = "";
    bucket.forEach((cue, i) => {
      const gap = i > 0 ? cue.start - bucket[i - 1].end : 0;
      text += i === 0 ? cue.text : `${gap > 4 ? "\n\n" : " "}${cue.text}`;
    });
    pages.push({
      number: pages.length + 1,
      text: text.trim(),
      source: "text",
      startSeconds: Math.floor(bucket[0].start),
      endSeconds: Math.ceil(Math.max(...bucket.map((c) => c.end))),
    });
    bucket = [];
  };
  for (const cue of cues) {
    if (bucket.length && cue.start - bucket[0].start >= segmentSeconds && /[.!?।]["')]?$/.test(bucket.at(-1)!.text)) flush();
    else if (bucket.length && cue.start - bucket[0].start >= segmentSeconds * 2) flush(); // no sentence end for too long
    bucket.push(cue);
  }
  flush();
  return pages;
}

export function extractTranscript(raw: string, format: "subtitles" | "timestamped"): ExtractionResult {
  const cues = format === "subtitles" ? parseSubtitles(raw) : parseTimestampedTranscript(raw);
  const pages = cuesToPages(cues);
  return {
    pages,
    pageCount: 0,
    ocrPageCount: 0,
    warnings: pages.length ? [] : ["No captions were found in the transcript file."],
  };
}

/** "1:05", "1:02:03". */
export function formatTimestamp(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** A link that opens the video at a moment (YouTube and Vimeo understand time fragments/params). */
export function videoLinkAt(url: string, startSeconds: number | null | undefined) {
  if (!startSeconds) return url;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtube.com" || host === "youtu.be" || host === "youtube-nocookie.com") {
      u.searchParams.set("t", `${Math.floor(startSeconds)}s`);
      return u.toString();
    }
    if (host === "vimeo.com") {
      u.hash = `t=${Math.floor(startSeconds)}s`;
      return u.toString();
    }
    return url;
  } catch {
    return url;
  }
}

/**
 * A privacy-enhanced YouTube embed (no tracking cookies, no unrelated
 * suggestions at the end) starting at a moment, or null for other sites.
 */
export function youtubeEmbedUrl(url: string, startSeconds?: number | null) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    let id: string | null = null;
    if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      id = u.searchParams.get("v") ?? (/^\/(?:embed|shorts|live)\/([\w-]{6,})/.exec(u.pathname)?.[1] ?? null);
    }
    if (!id || !/^[\w-]{6,20}$/.test(id)) return null;
    const params = new URLSearchParams({ rel: "0", modestbranding: "1", playsinline: "1" });
    if (startSeconds) params.set("start", String(Math.floor(startSeconds)));
    return `https://www.youtube-nocookie.com/embed/${id}?${params}`;
  } catch {
    return null;
  }
}

// Turns a chapter's indexed chunks back into readable book pages for a study
// session, and holds the small pure helpers the session uses (no server code).

export interface ChapterChunk {
  document_id: string;
  chunk_index: number;
  page_start: number | null;
  page_end: number | null;
  topic_number: number | null;
  topic_title: string | null;
  chapter_number: number;
  content: string;
}

export interface StudyPage {
  /** Page number in the book. */
  page: number;
  text: string;
  topics: string[];
}

/** Removes the overlap that chunking repeats at the start of each chunk. */
function withoutOverlap(previous: string, current: string) {
  const max = Math.min(700, previous.length, current.length);
  for (let n = max; n >= 30; n--) {
    if (previous.endsWith(current.slice(0, n))) return current.slice(n).trimStart();
  }
  return current;
}

/**
 * The chapter as pages of the main textbook (the document with page numbers and
 * the most text), in reading order. Very short pages are joined to the next one.
 */
export function buildStudyPages(chunks: ChapterChunk[], minChars = 250): StudyPage[] {
  const paged = chunks.filter((c) => c.page_start !== null);
  if (!paged.length) return [];
  const byDoc = new Map<string, ChapterChunk[]>();
  for (const c of paged) byDoc.set(c.document_id, [...(byDoc.get(c.document_id) ?? []), c]);
  const main = [...byDoc.values()].sort((a, b) => b.reduce((n, c) => n + c.content.length, 0) - a.reduce((n, c) => n + c.content.length, 0))[0];
  const ordered = [...main].sort((a, b) => a.chunk_index - b.chunk_index);

  const pages: StudyPage[] = [];
  let previous = "";
  for (const chunk of ordered) {
    const text = withoutOverlap(previous, chunk.content.trim());
    previous = chunk.content.trim();
    if (!text) continue;
    const page = chunk.page_start!;
    const topic = chunk.topic_title ? `${chunk.chapter_number}.${chunk.topic_number} ${chunk.topic_title}` : null;
    const last = pages.at(-1);
    if (last && last.page === page) {
      last.text = `${last.text}\n\n${text}`;
      if (topic && !last.topics.includes(topic)) last.topics.push(topic);
    } else {
      pages.push({ page, text, topics: topic ? [topic] : [] });
    }
  }
  // Join very short pages (a heading or a caption) to the next page.
  const merged: StudyPage[] = [];
  for (const p of pages) {
    const last = merged.at(-1);
    if (last && last.text.length < minChars) {
      last.text = `${last.text}\n\n${p.text}`;
      last.topics = [...new Set([...last.topics, ...p.topics])];
    } else merged.push({ ...p });
  }
  return merged;
}

const words = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3);

/** Share of the page's meaningful words the child has read aloud (0–1). */
export function readingCoverage(pageText: string, spoken: string) {
  const target = new Set(words(pageText));
  if (!target.size) return 1;
  const said = new Set(words(spoken));
  let hit = 0;
  for (const w of target) if (said.has(w)) hit++;
  return hit / target.size;
}

export interface Assessment {
  /** 0–100: how much of the page's key ideas the child explained correctly. */
  score: number;
  verdict: "excellent" | "good" | "partial" | "try_again";
  /** Spoken back to the child. */
  feedback: string;
  /** Key ideas the child missed, for the parent report. */
  missed: string[];
}

/** Reads the model's JSON assessment, tolerating extra text or code fences around it. */
export function parseAssessment(raw: string): Assessment | null {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const data = JSON.parse(match[0]) as Partial<Assessment>;
    const score = Math.max(0, Math.min(100, Math.round(Number(data.score))));
    if (!Number.isFinite(score) || typeof data.feedback !== "string" || !data.feedback.trim()) return null;
    const verdict = (["excellent", "good", "partial", "try_again"] as const).includes(data.verdict as Assessment["verdict"])
      ? (data.verdict as Assessment["verdict"])
      : score >= 85 ? "excellent" : score >= 65 ? "good" : score >= 35 ? "partial" : "try_again";
    return { score, verdict, feedback: data.feedback.trim(), missed: Array.isArray(data.missed) ? data.missed.filter((m): m is string => typeof m === "string").slice(0, 5) : [] };
  } catch {
    return null;
  }
}

/** What the child said they want, from a spoken or typed answer. */
export function studyChoice(answer: string): "read" | "explain" | "self" | null {
  const a = answer.toLowerCase();
  if (/\b(my ?self|i('| wi)ll read|i want to read|i read|me read|let me)\b/.test(a)) return "self";
  if (/\b(explain|step by step|teach|tell me)\b/.test(a)) return "explain";
  if (/\b(read|aloud|out loud)\b/.test(a)) return "read";
  return null;
}

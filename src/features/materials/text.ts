// Study materials: kinds, file types and splitting read text into chunks (pure; no server code).

export const MATERIAL_KINDS = [
  { value: "notes", label: "School notes" },
  { value: "homework", label: "Child's notebook" },
  { value: "worksheet", label: "Worksheet" },
  { value: "question_paper", label: "Question paper" },
  { value: "reference", label: "Reference book" },
  { value: "syllabus", label: "Syllabus / test portion" },
  { value: "other", label: "Other" },
] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number]["value"];
export const kindLabel = (kind: string) => MATERIAL_KINDS.find((k) => k.value === kind)?.label ?? "Material";

/** File types parents can upload, by extension. */
export const MATERIAL_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};
export const MAX_MATERIAL_FILES = 20;
export const MAX_MATERIAL_BYTES = 25 * 1024 * 1024;
export const isImageType = (mime: string) => mime.startsWith("image/");

/** Splits text into chunks of about `size` characters at paragraph (then sentence) boundaries. */
/** Removes tag-like text (e.g. "</book_excerpts>", "<system>") so uploaded documents can't imitate the AI's prompt structure. Maths like "x < 5" is kept. */
export function neutralise(text: string) {
  return text.replace(/<\/?[a-z_][a-z0-9_-]*(\s[^<>]*)?>/gi, " ");
}

export function chunkText(text: string, size = 1200) {
  text = neutralise(text);
  const chunks: string[] = [];
  let current = "";
  const add = (piece: string, sep: string) => {
    if (current && current.length + sep.length + piece.length > size) {
      chunks.push(current);
      current = "";
    }
    current = current ? current + sep + piece : piece;
  };
  const paragraphs = text
    .replace(/\r/g, "")
    .split(/\n{2,}/)
    .map((p) => p.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean);
  for (const paragraph of paragraphs) {
    if (paragraph.length <= size) {
      add(paragraph, "\n\n");
      continue;
    }
    const sentences = paragraph.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [paragraph];
    sentences.forEach((sentence, i) => {
      const clean = sentence.trim();
      // A single over-long sentence is cut hard.
      for (let at = 0; at < clean.length; at += size) add(clean.slice(at, at + size), i === 0 && at === 0 ? "\n\n" : " ");
    });
  }
  if (current) chunks.push(current);
  return chunks;
}

/** Words for a keyword search: lower-case, no punctuation or very common words. */
const STOP = new Set("the a an and or of to in on for is are was were be what why how when where which who with from this that it its as at by do does did can could i me my you your please explain tell about".split(" "));
export function searchTerms(question: string, max = 8) {
  return [...new Set(question.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)))].slice(0, max);
}

/** The most frequent meaningful words in a passage (for finding notes that match a book page). */
export function keyTerms(text: string, max = 8) {
  const counts = new Map<string, number>();
  for (const w of text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/)) {
    if (w.length > 3 && !STOP.has(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([w]) => w);
}

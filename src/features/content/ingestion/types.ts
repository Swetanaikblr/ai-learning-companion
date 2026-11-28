/**
 * Shared types for the content ingestion pipeline.
 *
 * The pipeline itself (pipeline.ts and the pure modules it calls) has no
 * dependency on Supabase, Claude or Voyage: those arrive through the
 * interfaces below, so the whole flow runs in tests without network access.
 */

export const SUPPORTED_MIME_TYPES = {
  "application/pdf": { label: "PDF", extensions: [".pdf"] },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { label: "Word (.docx)", extensions: [".docx"] },
  "text/plain": { label: "Text", extensions: [".txt"] },
  "text/markdown": { label: "Markdown", extensions: [".md"] },
  "text/vtt": { label: "Subtitles (.vtt)", extensions: [".vtt"] },
  "application/x-subrip": { label: "Subtitles (.srt)", extensions: [".srt"] },
  "image/png": { label: "PNG scan", extensions: [".png"] },
  "image/jpeg": { label: "JPEG scan", extensions: [".jpg", ".jpeg"] },
  "image/webp": { label: "WebP scan", extensions: [".webp"] },
} as const;

export type SupportedMimeType = keyof typeof SUPPORTED_MIME_TYPES;
export type ImageMimeType = "image/png" | "image/jpeg" | "image/webp";

/** Largest original accepted (matches the storage bucket limit). */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

export function isSupportedMimeType(value: string): value is SupportedMimeType {
  return value in SUPPORTED_MIME_TYPES;
}

export type IngestionStage = "upload" | "extract" | "ocr" | "structure" | "chunk" | "embed" | "store" | "done";

/** One page of extracted text. `number` is null when the format has no pages (DOCX). */
export interface ExtractedPage {
  number: number | null;
  text: string;
  source: "text" | "ocr";
  /** Video transcripts: where this segment starts and ends in the video, in seconds. */
  startSeconds?: number;
  endSeconds?: number;
}

export interface ExtractionResult {
  pages: ExtractedPage[];
  /** Pages in the original file (0 for formats without pages). */
  pageCount: number;
  ocrPageCount: number;
  warnings: string[];
}

/** A paragraph-level block with the curriculum position it was found under. */
export interface StructuredBlock {
  text: string;
  page: number | null;
  chapterNumber: number | null;
  chapterTitle: string | null;
  topicNumber: number | null;
  topicTitle: string | null;
  /** True for a detected heading line (kept for context, never chunked alone). */
  isHeading: boolean;
}

export interface OutlineChapter {
  number: number;
  title: string;
  topics: { number: number; title: string }[];
}

export interface ChunkDraft {
  index: number;
  content: string;
  heading: string | null;
  pageStart: number | null;
  pageEnd: number | null;
  chapterNumber: number | null;
  topicNumber: number | null;
  tokenCount: number;
  contentSha256: string;
  source: "text" | "ocr" | "mixed";
}

/** What the pipeline knows about the version being processed. */
export interface VersionContext {
  versionId: string;
  documentId: string;
  versionNumber: number;
  storagePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  fileSha256: string;
  boardCode: string;
  gradeId: number;
  gradeName: string;
  subjectId: string;
  subjectName: string;
  documentTitle: string;
  language: string;
  /** Set when the document was uploaded for one chapter (or topic) only. */
  chapter: { id: string; number: number; title: string } | null;
  topic: { id: string; number: number; title: string } | null;
}

export interface ChunkRow {
  document_id: string;
  version_id: string;
  board_code: string;
  grade_id: number;
  subject_id: string;
  chapter_id: string | null;
  topic_id: string | null;
  chunk_index: number;
  content: string;
  heading: string | null;
  page_start: number | null;
  page_end: number | null;
  token_count: number;
  content_sha256: string;
  embedding: string | null;
  metadata: Record<string, unknown>;
}

export interface OutlineIds {
  chapters: Record<string, string>;
  topics: Record<string, string>;
}

export interface CompletionStats {
  text_sha256: string;
  page_count: number;
  ocr_page_count: number;
  token_count: number;
  embedding_model: string | null;
}

export type LogLevel = "info" | "warn" | "error";

/** Database operations the pipeline needs. Implemented for Supabase and for tests. */
export interface ContentRepository {
  /** Claims the version for processing; null when it is already running or done. */
  startVersion(versionId: string): Promise<VersionContext | null>;
  setStage(versionId: string, stage: IngestionStage): Promise<void>;
  /** Another ready version whose extracted text has this fingerprint, if any. */
  findReadyVersionWithText(
    textSha256: string,
    excludeVersionId: string,
  ): Promise<{ documentId: string; documentTitle: string; versionNumber: number } | null>;
  ensureOutline(versionId: string, outline: OutlineChapter[]): Promise<OutlineIds>;
  insertChunks(rows: ChunkRow[]): Promise<void>;
  completeVersion(versionId: string, stats: CompletionStats): Promise<void>;
  failVersion(versionId: string, stage: IngestionStage, message: string): Promise<void>;
  log(versionId: string, level: LogLevel, stage: IngestionStage, message: string, details?: Record<string, unknown>): Promise<void>;
}

export interface ContentStorage {
  download(path: string): Promise<Uint8Array>;
}

export interface OcrPageText {
  page: number;
  text: string;
}

/** Reads text from scanned pages. */
export interface OcrProvider {
  readonly name: string;
  /** `pdf` contains only the pages to read; `pageNumbers` are their numbers in the original. */
  readPdfPages(pdf: Uint8Array, pageNumbers: number[], language: string): Promise<OcrPageText[]>;
  readImage(image: Uint8Array, mimeType: ImageMimeType, language: string): Promise<string>;
}

export interface Embedder {
  readonly model: string;
  readonly dimensions: number;
  embedDocuments(texts: string[]): Promise<number[][]>;
}

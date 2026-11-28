import { buildChunks, DEFAULT_CHUNK_OPTIONS, type ChunkOptions } from "./chunk";
import { compressRanges, ExtractionError, extractDocument } from "./extract";
import { detectStructure } from "./structure";
import { sha256Hex, stripRunningHeaders } from "./text";
import type {
  ChunkDraft,
  ChunkRow,
  ContentRepository,
  ContentStorage,
  Embedder,
  IngestionStage,
  OcrProvider,
  VersionContext,
} from "./types";

/** Must match the vector(...) size of academic.content_chunks.embedding. */
export const EMBEDDING_DIMENSIONS = 1024;
/** Inputs per embedding request, capped both by count and by estimated tokens. */
const EMBED_BATCH = 64;
const EMBED_BATCH_TOKENS = 8000;
/** Waits after a rate-limit (429) response before retrying the same batch. */
const RATE_LIMIT_WAITS_MS = [20_000, 40_000, 60_000, 60_000, 60_000, 60_000];
const INSERT_BATCH = 100;

export interface PipelineDeps {
  repo: ContentRepository;
  storage: ContentStorage;
  ocr: OcrProvider | null;
  embedder: Embedder | null;
  chunkOptions?: ChunkOptions;
  /** Replaceable in tests so rate-limit back-off does not really wait. */
  sleep?: (ms: number) => Promise<void>;
}

/** Why an embedding request may succeed if repeated: rate limit, or a temporary outage/timeout. */
function retryReason(error: unknown): "rate-limit" | "transient" | null {
  const status = (error as { statusCode?: number; status?: number } | null)?.statusCode ?? (error as { status?: number } | null)?.status;
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : JSON.stringify(error ?? "");
  if (status === 429 || /\b429\b|rate limit/i.test(message)) return "rate-limit";
  if ((status !== undefined && status >= 500) || /timeout|timed out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|socket hang up|fetch failed|network/i.test(message)) {
    return "transient";
  }
  return null;
}

/** Groups chunks into requests of at most EMBED_BATCH inputs and EMBED_BATCH_TOKENS tokens. */
export function embeddingBatches<T extends { tokenCount: number }>(items: T[]): T[][] {
  const batches: T[][] = [];
  let current: T[] = [];
  let tokens = 0;
  for (const item of items) {
    const cost = item.tokenCount + 30; // + curriculum header
    if (current.length > 0 && (current.length >= EMBED_BATCH || tokens + cost > EMBED_BATCH_TOKENS)) {
      batches.push(current);
      current = [];
      tokens = 0;
    }
    current.push(item);
    tokens += cost;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

export type PipelineResult =
  | { status: "ready"; chunkCount: number; pageCount: number; ocrPageCount: number }
  | { status: "failed"; stage: IngestionStage; error: string }
  | { status: "skipped"; reason: string };

class PipelineError extends Error {
  constructor(
    message: string,
    readonly stage: IngestionStage,
  ) {
    super(message);
  }
}

/** Text shown to the model for embedding: where the passage sits in the curriculum, then the passage. */
export function embeddingInput(ctx: VersionContext, chunk: Pick<ChunkDraft, "heading" | "content">): string {
  const scope = `${ctx.boardCode} ${ctx.gradeName} · ${ctx.subjectName}`;
  return chunk.heading ? `${scope} · ${chunk.heading}\n\n${chunk.content}` : `${scope}\n\n${chunk.content}`;
}

/** Fingerprint of the document's text, insensitive to whitespace and case (for duplicate detection). */
export function textFingerprint(pages: { text: string }[]): string {
  return sha256Hex(pages.map((p) => p.text).join("\n").toLowerCase().replace(/\s+/g, " ").trim());
}

export async function processContentVersion(versionId: string, deps: PipelineDeps): Promise<PipelineResult> {
  const { repo, storage } = deps;
  const ctx = await repo.startVersion(versionId);
  if (!ctx) return { status: "skipped", reason: "Version is already processing or finished." };

  let stage: IngestionStage = "extract";
  const enter = async (next: IngestionStage) => {
    stage = next;
    await repo.setStage(versionId, next);
  };
  const info = (message: string, details?: Record<string, unknown>) => repo.log(versionId, "info", stage, message, details);
  const warn = (message: string, details?: Record<string, unknown>) => repo.log(versionId, "warn", stage, message, details);

  try {
    await info(`Processing ${ctx.fileName} (version ${ctx.versionNumber}, ${formatBytes(ctx.sizeBytes)})`, {
      scope: `${ctx.boardCode} / ${ctx.gradeName} / ${ctx.subjectName}${ctx.chapter ? ` / Chapter ${ctx.chapter.number}` : ""}`,
    });

    if (!deps.embedder) {
      throw new PipelineError("Embeddings are not configured. Set VOYAGE_API_KEY, then retry.", "embed");
    }
    if (deps.embedder.dimensions !== EMBEDDING_DIMENSIONS) {
      throw new PipelineError(
        `Embedding size ${deps.embedder.dimensions} does not match the database (${EMBEDDING_DIMENSIONS}).`,
        "embed",
      );
    }

    // 1. Original file, checked against the hash recorded at upload.
    const bytes = await storage.download(ctx.storagePath);
    if (sha256Hex(bytes) !== ctx.fileSha256) {
      throw new PipelineError("The stored file does not match the uploaded file (hash mismatch).", "extract");
    }

    // 2. Text (OCR for scanned pages).
    const extraction = await extractDocument(bytes, {
      mimeType: ctx.mimeType,
      language: ctx.language,
      ocr: deps.ocr,
      onProgress: async (message, details) => {
        if ((stage as IngestionStage) !== "ocr") await enter("ocr");
        await info(message, details);
      },
    });
    if ((stage as IngestionStage) === "ocr") await enter("extract");
    for (const warning of extraction.warnings) await warn(warning);
    const { pages, removed } = stripRunningHeaders(extraction.pages);
    if (removed.length > 0) await info(`Removed running headers/footers`, { lines: removed.slice(0, 10) });
    const characters = pages.reduce((n, p) => n + p.text.length, 0);
    await info(`Extracted ${characters.toLocaleString("en-IN")} characters`, {
      pages: extraction.pageCount,
      ocr_pages: extraction.ocrPageCount,
    });
    if (characters < 50) throw new PipelineError("No readable text was found in this file.", "extract");

    // 3. Duplicate content (same text as another published version), checked before paying for embeddings.
    const textSha = textFingerprint(pages);
    const duplicate = await repo.findReadyVersionWithText(textSha, versionId);
    if (duplicate) {
      throw new PipelineError(
        `Duplicate content: this text is identical to version ${duplicate.versionNumber} of "${duplicate.documentTitle}".`,
        "extract",
      );
    }

    // 4. Chapter / topic structure.
    await enter("structure");
    const structure = detectStructure(pages, {
      fixedChapter: ctx.chapter ? { number: ctx.chapter.number, title: ctx.chapter.title } : null,
      fixedTopic: ctx.topic ? { number: ctx.topic.number, title: ctx.topic.title } : null,
    });
    for (const warning of structure.warnings) await warn(warning);
    await info(`Found ${structure.outline.length} chapter(s), ${structure.outline.reduce((n, c) => n + c.topics.length, 0)} topic(s)`, {
      outline: structure.outline.map((c) => ({ chapter: c.number, title: c.title, topics: c.topics.map((t) => `${c.number}.${t.number} ${t.title}`) })),
    });

    // 5. Chunks.
    await enter("chunk");
    const chunks = buildChunks(structure.blocks, pages, deps.chunkOptions ?? DEFAULT_CHUNK_OPTIONS);
    if (chunks.length === 0) throw new PipelineError("The document produced no content chunks.", "chunk");
    const unpaged = chunks.filter((c) => c.pageStart === null).length;
    await info(`Created ${chunks.length} chunks`, {
      tokens: chunks.reduce((n, c) => n + c.tokenCount, 0),
      without_chapter: chunks.filter((c) => c.chapterNumber === null).length,
      without_page: unpaged,
    });

    const ids = await repo.ensureOutline(versionId, structure.outline);

    // 6. Embeddings.
    await enter("embed");
    const embeddings: number[][] = [];
    const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const batches = embeddingBatches(chunks);
    for (const [b, batch] of batches.entries()) {
      let vectors: number[][] | null = null;
      for (let attempt = 0; vectors === null; attempt++) {
        try {
          vectors = await deps.embedder.embedDocuments(batch.map((c) => embeddingInput(ctx, c)));
        } catch (error) {
          const wait = RATE_LIMIT_WAITS_MS[attempt];
          const reason = retryReason(error);
          if (!reason || wait === undefined) throw error;
          await warn(
            reason === "rate-limit"
              ? `Rate limited by the embedding provider; retrying batch ${b + 1} of ${batches.length} in ${wait / 1000} s`
              : `Embedding request failed temporarily (${error instanceof Error ? error.message : String(error)}); retrying batch ${b + 1} of ${batches.length} in ${wait / 1000} s`,
            {
              attempt: attempt + 1,
              hint:
                reason === "rate-limit"
                  ? "Low rate limits usually mean the provider account has no payment method yet."
                  : "Timeouts can also happen if this computer went to sleep during processing.",
            },
          );
          await sleep(wait);
        }
      }
      if (vectors.length !== batch.length || vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)) {
        throw new PipelineError("The embedding provider returned an unexpected result.", "embed");
      }
      embeddings.push(...vectors);
      if (batches.length > 3 && (b + 1) % 5 === 0) await info(`Embedded ${embeddings.length} of ${chunks.length} chunks`);
    }
    await info(`Generated ${embeddings.length} embeddings with ${deps.embedder.model} in ${batches.length} request(s)`);

    // 7. Store chunks, then publish the version.
    await enter("store");
    // Video transcripts: "pages" are ~1-minute segments; keep their start time instead of a page number.
    const segments = new Map(pages.filter((p) => p.startSeconds !== undefined && p.number !== null).map((p) => [p.number!, p]));
    const timed = segments.size > 0;
    const rows: ChunkRow[] = chunks.map((chunk, i) => {
      const chapterId = chunk.chapterNumber !== null ? (ids.chapters[String(chunk.chapterNumber)] ?? null) : null;
      const topicId =
        chunk.chapterNumber !== null && chunk.topicNumber !== null
          ? (ids.topics[`${chunk.chapterNumber}.${chunk.topicNumber}`] ?? null)
          : null;
      return {
        document_id: ctx.documentId,
        version_id: versionId,
        board_code: ctx.boardCode,
        grade_id: ctx.gradeId,
        subject_id: ctx.subjectId,
        chapter_id: chapterId,
        topic_id: chapterId ? topicId : null,
        chunk_index: chunk.index,
        content: chunk.content,
        heading: chunk.heading,
        page_start: timed ? null : chunk.pageStart,
        page_end: timed ? null : chunk.pageEnd,
        token_count: chunk.tokenCount,
        content_sha256: chunk.contentSha256,
        embedding: `[${embeddings[i].join(",")}]`,
        metadata: {
          source: chunk.source,
          chapter_number: chunk.chapterNumber,
          topic_number: chunk.topicNumber,
          ...(timed && chunk.pageStart !== null
            ? { start_seconds: segments.get(chunk.pageStart)?.startSeconds, end_seconds: segments.get(chunk.pageEnd ?? chunk.pageStart)?.endSeconds }
            : {}),
        },
      };
    });
    for (let i = 0; i < rows.length; i += INSERT_BATCH) await repo.insertChunks(rows.slice(i, i + INSERT_BATCH));

    await repo.completeVersion(versionId, {
      text_sha256: textSha,
      page_count: extraction.pageCount,
      ocr_page_count: extraction.ocrPageCount,
      token_count: chunks.reduce((n, c) => n + c.tokenCount, 0),
      embedding_model: deps.embedder.model,
    });
    stage = "done";
    await repo.log(versionId, "info", "done", `Version ${ctx.versionNumber} is live with ${chunks.length} chunks`, {
      ocr_pages: extraction.ocrPageCount ? compressRanges(pages.filter((p) => p.source === "ocr").map((p) => p.number ?? 0)) : undefined,
    });
    return { status: "ready", chunkCount: chunks.length, pageCount: extraction.pageCount, ocrPageCount: extraction.ocrPageCount };
  } catch (error) {
    const failedStage = error instanceof PipelineError || error instanceof ExtractionError ? error.stage : stage;
    const message = friendlyError(error);
    try {
      await repo.log(versionId, "error", failedStage, message, {
        error: error instanceof Error ? { name: error.name, message: error.message } : String(error),
      });
      await repo.failVersion(versionId, failedStage, message);
    } catch (logError) {
      console.error("[content-ingestion] could not record failure", versionId, logError);
    }
    return { status: "failed", stage: failedStage, error: message };
  }
}

function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.startsWith("DUPLICATE_CONTENT")) return "Duplicate content: another published version has exactly the same text.";
  return message;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// End-to-end tests of the content ingestion pipeline against the real
// migrations (in-memory Postgres + pgvector), using the sample content in
// content/samples. Claude OCR and Voyage embeddings are replaced by local
// fakes, so no network or API keys are needed.
//
// Run with: npm run test:content

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { asUser, createDatabase } from "../db/pglite-supabase.mjs";
import { processContentVersion, type PipelineDeps } from "../../src/features/content/ingestion/pipeline";
import { sha256Hex } from "../../src/features/content/ingestion/text";
import type {
  ChunkRow,
  ContentRepository,
  ContentStorage,
  Embedder,
  OcrProvider,
  VersionContext,
} from "../../src/features/content/ingestion/types";
import { buildSampleFile, loadSampleManifest, type SampleEntry, type SampleFile } from "./samples.mjs";

const ADMIN = "ad000000-0000-4000-8000-000000000001";
const PARENT_A = "a0000000-0000-4000-8000-000000000001";

type Db = Awaited<ReturnType<typeof createDatabase>>;
let db: Db;

const asService = <T,>(fn: () => Promise<T>) => asUser(db, null, fn, { role: "service_role" }) as Promise<T>;
const rows = async <T = Record<string, unknown>,>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as T[];
const one = async <T = Record<string, unknown>,>(sql: string, params: unknown[] = []) => (await rows<T>(sql, params))[0];

// ---------------------------------------------------------------------------
// Test doubles for storage, OCR and embeddings
// ---------------------------------------------------------------------------

const files = new Map<string, Uint8Array>();
const storage: ContentStorage = {
  async download(path) {
    const bytes = files.get(path);
    if (!bytes) throw new Error(`not found: ${path}`);
    return bytes;
  },
};

const STOP = new Set("a an and are as at be by for from has in is it its of on or so that the their this to was we with which why each one".split(" "));
/** Deterministic bag-of-words embedding: similar wording -> similar vectors. */
export function fakeEmbedding(text: string): number[] {
  const v = new Array(1024).fill(0);
  for (const raw of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (STOP.has(raw) || raw.length < 3) continue;
    const word = raw.slice(0, 7);
    const h = Number.parseInt(sha256Hex(word).slice(0, 8), 16);
    v[h % 1024] += 1;
  }
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}
const vector = (values: number[]) => `[${values.join(",")}]`;

const fakeEmbedder: Embedder = {
  model: "fake-bow-1024",
  dimensions: 1024,
  embedDocuments: async (texts) => texts.map(fakeEmbedding),
};

const ocrCalls: number[][] = [];
function fakeOcrFor(file: SampleFile): OcrProvider {
  return {
    name: "fake-ocr",
    async readPdfPages(_pdf, pageNumbers) {
      ocrCalls.push(pageNumbers);
      return pageNumbers.map((n) => ({ page: n, text: file.pageTexts[n - 1] ?? "" }));
    },
    async readImage() {
      return "";
    },
  };
}

// ---------------------------------------------------------------------------
// Repository on PGlite: same SQL functions the Supabase repository calls
// ---------------------------------------------------------------------------

interface VersionJoinRow {
  id: string; document_id: string; version_number: number; storage_path: string; file_name: string; mime_type: string;
  size_bytes: number | string; file_sha256: string; board_code: string; grade_id: number; grade_name: string; subject_id: string;
  subject_name: string; title: string; language: string; ch_id: string | null; chapter_number: number; ch_title: string;
  t_id: string | null; topic_number: number; t_title: string;
}

const repo: ContentRepository = {
  async startVersion(versionId) {
    return asService(async () => {
      const started = await one<{ id: string | null }>("select * from academic.start_content_version($1)", [versionId]);
      if (!started?.id) return null;
      const r = await one<VersionJoinRow>(
        `select v.*, d.title, d.language, d.board_code, d.grade_id, d.subject_id, s.name as subject_name, g.name as grade_name,
                ch.id as ch_id, ch.chapter_number, ch.title as ch_title, t.id as t_id, t.topic_number, t.title as t_title
         from academic.content_versions v
         join academic.content_documents d on d.id = v.document_id
         join academic.subjects s on s.id = d.subject_id
         join academic.grades g on g.id = d.grade_id
         left join academic.chapters ch on ch.id = d.chapter_id
         left join academic.topics t on t.id = d.topic_id
         where v.id = $1`,
        [versionId],
      );
      const ctx: VersionContext = {
        versionId: r.id, documentId: r.document_id, versionNumber: r.version_number, storagePath: r.storage_path,
        fileName: r.file_name, mimeType: r.mime_type, sizeBytes: Number(r.size_bytes), fileSha256: r.file_sha256,
        boardCode: r.board_code, gradeId: r.grade_id, gradeName: r.grade_name, subjectId: r.subject_id,
        subjectName: r.subject_name, documentTitle: r.title, language: r.language,
        chapter: r.ch_id ? { id: r.ch_id, number: r.chapter_number, title: r.ch_title } : null,
        topic: r.t_id ? { id: r.t_id, number: r.topic_number, title: r.t_title } : null,
      };
      return ctx;
    });
  },
  async setStage(versionId, stage) {
    await asService(() => db.query("select academic.set_content_version_stage($1, $2)", [versionId, stage]));
  },
  async findReadyVersionWithText(textSha256, excludeVersionId) {
    const r = await asService(() =>
      one<{ document_id: string; version_number: number; title: string }>(
        `select v.document_id, v.version_number, d.title from academic.content_versions v
         join academic.content_documents d on d.id = v.document_id
         where v.text_sha256 = $1 and v.status = 'ready' and v.id <> $2 limit 1`,
        [textSha256, excludeVersionId],
      ),
    );
    return r ? { documentId: r.document_id, versionNumber: r.version_number, documentTitle: r.title } : null;
  },
  async ensureOutline(versionId, outline) {
    const r = await asService(() =>
      one<{ ids: { chapters: Record<string, string>; topics: Record<string, string> } }>(
        "select academic.ensure_content_outline($1, $2::jsonb) as ids",
        [versionId, JSON.stringify(outline)],
      ),
    );
    return r.ids;
  },
  async insertChunks(chunkRows: ChunkRow[]) {
    await asService(async () => {
      for (const c of chunkRows) {
        await db.query(
          `insert into academic.content_chunks
             (document_id, version_id, board_code, grade_id, subject_id, chapter_id, topic_id, chunk_index, content,
              heading, page_start, page_end, token_count, content_sha256, embedding, metadata)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::extensions.vector,$16::jsonb)`,
          [c.document_id, c.version_id, c.board_code, c.grade_id, c.subject_id, c.chapter_id, c.topic_id, c.chunk_index,
           c.content, c.heading, c.page_start, c.page_end, c.token_count, c.content_sha256, c.embedding, JSON.stringify(c.metadata)],
        );
      }
    });
  },
  async completeVersion(versionId, stats) {
    await asService(() => db.query("select academic.complete_content_version($1, $2::jsonb)", [versionId, JSON.stringify(stats)]));
  },
  async failVersion(versionId, stage, message) {
    await asService(() => db.query("select academic.fail_content_version($1, $2, $3)", [versionId, stage, message]));
  },
  async log(versionId, level, stage, message, details = {}) {
    await asService(() =>
      db.query("insert into academic.ingestion_logs (version_id, level, stage, message, details) values ($1,$2,$3,$4,$5::jsonb)", [
        versionId, level, stage, message, JSON.stringify(details),
      ]),
    );
  },
};

// ---------------------------------------------------------------------------
// Helpers: upload (what finalizeContentUpload does) and process
// ---------------------------------------------------------------------------

async function subjectId(gradeId: number, code: string) {
  return (await one<{ id: string }>("select id from academic.subjects where grade_id = $1 and code = $2", [gradeId, code])).id;
}

async function upload(file: SampleFile, options: { documentId?: string; chapterId?: string | null } = {}) {
  const versionId = randomUUID();
  const path = `CBSE/grade-${file.entry.gradeId}/${file.entry.subjectCode.toLowerCase()}/${versionId}/${file.fileName}`;
  files.set(path, file.bytes);
  const document = {
    board_code: "CBSE",
    grade_id: file.entry.gradeId,
    subject_id: await subjectId(file.entry.gradeId, file.entry.subjectCode),
    chapter_id: options.chapterId ?? null,
    title: file.entry.title,
    document_type: file.entry.documentType,
    language: file.entry.language,
    source: "AI Learning Companion sample content",
    license: "Original test content, written for this project",
  };
  const fileMeta = { storage_path: path, file_name: file.fileName, mime_type: file.mimeType, size_bytes: file.bytes.byteLength, sha256: sha256Hex(file.bytes) };
  const version = await asService(() =>
    one<{ id: string; document_id: string; version_number: number }>(
      "select * from academic.register_content_version($1, $2, $3::jsonb, $4::jsonb, $5)",
      [versionId, options.documentId ?? null, JSON.stringify(document), JSON.stringify(fileMeta), ADMIN],
    ),
  );
  return version;
}

function deps(file: SampleFile, overrides: Partial<PipelineDeps> = {}): PipelineDeps {
  return { repo, storage, ocr: fakeOcrFor(file), embedder: fakeEmbedder, ...overrides };
}

async function chapterFor(gradeId: number, code: string, number: number) {
  return one<{ id: string; title: string }>(
    `select ch.id, ch.title from academic.chapters ch join academic.subjects s on s.id = ch.subject_id
     where s.grade_id = $1 and s.code = $2 and ch.chapter_number = $3`,
    [gradeId, code, number],
  );
}

interface SearchRow {
  grade_id: number;
  version_id: string;
  document_id: string;
  chapter_number: number | null;
  chapter_title: string | null;
  topic_number: number | null;
  page_start: number | null;
  content: string;
  heading: string | null;
}
async function search(gradeId: number | null, query: string, extra: { subjectId?: string; chapterId?: string; keywordOnly?: boolean } = {}) {
  return rows<SearchRow>(
    `select * from academic.search_content(
       p_grade_id => $1::smallint, query_embedding => $2::extensions.vector, query_text => $3,
       p_subject_id => $4::uuid, p_chapter_id => $5::uuid, match_count => 8)`,
    [gradeId, extra.keywordOnly ? null : vector(fakeEmbedding(query)), query, extra.subjectId ?? null, extra.chapterId ?? null],
  );
}

// ---------------------------------------------------------------------------

const ingested = new Map<string, { versionId: string; documentId: string; file: SampleFile }>();
let manifest: SampleEntry[];

before(async () => {
  db = await createDatabase();
  manifest = await loadSampleManifest();

  // Ingest every sample (grades 6-10), as an admin would.
  for (const entry of manifest) {
    const file = await buildSampleFile(entry);
    let chapterId: string | null = null;
    if (entry.chapter) {
      // A chapter-scoped upload ("new chapter" in the upload form).
      await db.query(
        `insert into academic.chapters (subject_id, chapter_number, title) values ($1, $2, $3) on conflict do nothing`,
        [await subjectId(entry.gradeId, entry.subjectCode), entry.chapter.number, entry.chapter.title],
      );
      chapterId = (await chapterFor(entry.gradeId, entry.subjectCode, entry.chapter.number)).id;
    }
    const version = await upload(file, { chapterId });
    const result = await processContentVersion(version.id, deps(file));
    assert.equal(result.status, "ready", `${entry.source}: ${JSON.stringify(result)}`);
    ingested.set(entry.source, { versionId: version.id, documentId: version.document_id, file });
  }
});

after(async () => {
  await db?.close();
});

describe("ingestion pipeline", () => {
  test("ingests sample content for all five grades", async () => {
    const perGrade = await rows<{ grade_id: number; docs: number; chunks: number }>(
      `select d.grade_id, count(distinct d.id)::int as docs, count(c.id)::int as chunks
       from academic.content_documents d
       join academic.content_chunks c on c.version_id = d.current_version_id
       where d.status = 'ready' group by d.grade_id order by d.grade_id`,
    );
    assert.deepEqual(perGrade.map((r) => r.grade_id), [6, 7, 8, 9, 10]);
    for (const r of perGrade) assert.ok(r.chunks >= 2, `grade ${r.grade_id} has chunks`);

    const versions = await rows<{ status: string; stage: string; embedding_model: string; text_sha256: string }>(
      "select status, stage, embedding_model, text_sha256 from academic.content_versions",
    );
    assert.ok(versions.every((v) => v.status === "ready" && v.stage === "done" && v.embedding_model === "fake-bow-1024" && v.text_sha256));
  });

  test("every chunk carries the grade and subject of its document", async () => {
    const mismatched = await rows(
      `select c.id from academic.content_chunks c join academic.content_documents d on d.id = c.document_id
       where c.grade_id <> d.grade_id or c.subject_id <> d.subject_id or c.board_code <> d.board_code or c.embedding is null`,
    );
    assert.equal(mismatched.length, 0);
  });

  test("keeps chapter, topic and page references", async () => {
    const chunk = await one<{ chapter_number: number; topic_number: number; topic_title: string; page_start: number; page_end: number; heading: string }>(
      `select ch.chapter_number, t.topic_number, t.title as topic_title, c.page_start, c.page_end, c.heading
       from academic.content_chunks c
       join academic.chapters ch on ch.id = c.chapter_id
       join academic.topics t on t.id = c.topic_id
       where c.grade_id = 7 and c.content like '%stomata%'`,
    );
    assert.equal(chunk.chapter_number, 1);
    assert.equal(chunk.topic_number, 1);
    assert.equal(chunk.page_start, 1);
    assert.match(chunk.heading, /^Chapter 1: Nutrition in Plants › 1\.1 How Green Plants Make Their Food$/);

    // Chapter 2 of grade 7 science did not exist: created from the document's headings.
    assert.equal((await chapterFor(7, "SCI", 2)).title, "Heat");
    const heatTopics = await rows<{ topic_number: number; title: string }>(
      `select t.topic_number, t.title from academic.topics t where t.chapter_id = $1 order by 1`,
      [(await chapterFor(7, "SCI", 2)).id],
    );
    assert.deepEqual(heatTopics.map((t) => `${t.topic_number} ${t.title}`), ["1 Hot and Cold", "2 How Heat Travels"]);

    // Text that continues onto the next page keeps the full page range.
    const spanning = await one<{ page_start: number; page_end: number }>(
      "select page_start, page_end from academic.content_chunks where grade_id = 6 and content like '%Triangular numbers come from%'",
    );
    assert.deepEqual([spanning.page_start, spanning.page_end], [1, 2]);
  });

  test("existing curriculum titles are never overwritten by a document", async () => {
    // The seed already names grade 7 science chapter 1; the document's heading does not replace it.
    assert.equal((await chapterFor(7, "SCI", 1)).title, "Test Chapter: Living Things Around Us");
  });

  test("removes running headers and page numbers, and ignores the table of contents", async () => {
    assert.equal((await rows("select id from academic.content_chunks where content like '%not textbook text%'")).length, 0);
    const grade9Chapters = await rows<{ chapter_number: number }>(
      `select distinct ch.chapter_number from academic.content_chunks c join academic.chapters ch on ch.id = c.chapter_id
       where c.grade_id = 9 order by 1`,
    );
    assert.deepEqual(grade9Chapters.map((c) => c.chapter_number), [1, 2]);
    const contents = await one<{ chapter_id: string | null; page_start: number }>(
      "select chapter_id, page_start from academic.content_chunks where grade_id = 9 and content like 'Contents%'",
    );
    assert.equal(contents.chapter_id, null, "the contents page belongs to no chapter");
  });

  test("scanned pages go through OCR and keep their chapter", async () => {
    const { versionId } = ingested.get("grade-08-science-scanned.md")!;
    assert.deepEqual(ocrCalls, [[1, 2]]);
    const version = await one<{ ocr_page_count: number; page_count: number }>("select ocr_page_count, page_count from academic.content_versions where id = $1", [versionId]);
    assert.deepEqual([version.ocr_page_count, version.page_count], [2, 2]);
    const chunks = await rows<{ source: string; chapter_number: number; topic_number: number; page_start: number }>(
      `select c.metadata ->> 'source' as source, ch.chapter_number, t.topic_number, c.page_start
       from academic.content_chunks c join academic.chapters ch on ch.id = c.chapter_id left join academic.topics t on t.id = c.topic_id
       where c.version_id = $1 order by c.chunk_index`,
      [versionId],
    );
    assert.ok(chunks.length >= 2);
    assert.ok(chunks.every((c) => c.source === "ocr" && c.chapter_number === 2));
    assert.deepEqual(chunks.map((c) => [c.topic_number, c.page_start]), [[1, 1], [2, 2]]);
  });

  test("Hindi text is stored in Devanagari with its chapter and topics", async () => {
    const chunks = await rows<{ content: string; page_start: number | null; topic_title: string }>(
      `select c.content, c.page_start, t.title as topic_title from academic.content_chunks c
       join academic.topics t on t.id = c.topic_id where c.grade_id = 6 and c.content ~ '[ऀ-ॿ]' order by c.chunk_index`,
    );
    assert.deepEqual(chunks.map((c) => c.topic_title), ["पेड़-पौधे और हम", "पानी बचाना"]);
    assert.ok(chunks.every((c) => c.page_start === null), "text files have no page numbers");
    const hits = await search(6, "पानी", { keywordOnly: true });
    assert.ok(hits[0]?.content.includes("पानी"));
  });

  test("logs every stage of processing", async () => {
    const { versionId } = ingested.get("grade-07-science.md")!;
    const stages = (await rows<{ stage: string }>("select distinct stage from academic.ingestion_logs where version_id = $1", [versionId])).map((r) => r.stage);
    for (const stage of ["extract", "structure", "chunk", "embed", "done"]) assert.ok(stages.includes(stage), `log for ${stage}`);
    const scannedStages = (await rows<{ stage: string }>("select distinct stage from academic.ingestion_logs where version_id = $1", [ingested.get("grade-08-science-scanned.md")!.versionId])).map((r) => r.stage);
    assert.ok(scannedStages.includes("ocr"));
  });
});

describe("retrieval", () => {
  test("never mixes grades: the same question returns only the asked grade's content", async () => {
    const grade7 = await search(7, "how do plants make food by photosynthesis using chlorophyll");
    const grade10 = await search(10, "how do plants make food by photosynthesis using chlorophyll");
    assert.ok(grade7.length > 0 && grade10.length > 0);
    assert.ok(grade7.every((r) => r.grade_id === 7));
    assert.ok(grade10.every((r) => r.grade_id === 10));
    assert.equal(grade7[0].chapter_title, "Test Chapter: Living Things Around Us"); // grade 7 chapter 1 (seeded title)
    assert.match(grade7[0].content, /autotrophs/);
    assert.equal(grade10[0].chapter_title, "Life Processes");
    for (const g of [6, 8, 9]) assert.ok((await search(g, "photosynthesis chlorophyll")).every((r) => r.grade_id === g));
  });

  test("a grade is mandatory", async () => {
    await assert.rejects(search(null, "photosynthesis"), /grade is required/);
  });

  test("filters by subject and chapter", async () => {
    const ch2 = await chapterFor(6, "MATH", 2);
    const results = await search(6, "angles measured in degrees", { chapterId: ch2.id });
    assert.ok(results.length > 0);
    assert.ok(results.every((r) => r.chapter_number === 2));
    assert.match(results[0].content, /protractor/);

    const hindi = await subjectId(6, "HIN");
    assert.ok((await search(6, "angles", { subjectId: hindi })).every((r) => r.content.match(/[ऀ-ॿ]/)));
  });

  test("returns the exact content of a chapter in reading order", async () => {
    const heat = await chapterFor(7, "SCI", 2);
    const content = await rows<{ chunk_index: number; topic_number: number; page_start: number; content: string }>(
      "select * from academic.get_chapter_content(7::smallint, $1)",
      [heat.id],
    );
    assert.deepEqual(content.map((c) => c.topic_number), [1, 2]);
    assert.match(content[0].content, /thermometer/);
    assert.match(content[1].content, /conduction/);
    const indexes = content.map((c) => c.chunk_index);
    assert.deepEqual(indexes, [...indexes].sort((a, b) => a - b));
    // Asking for that chapter with another grade returns nothing.
    assert.equal((await rows("select * from academic.get_chapter_content(8::smallint, $1)", [heat.id])).length, 0);
  });

  test("keyword-only search works without embeddings", async () => {
    const results = await search(9, "irrational", { keywordOnly: true });
    assert.ok(results.length > 0 && results.every((r) => r.grade_id === 9));
    assert.match(results[0].content, /irrational/i);
  });

  test("the database rejects a chunk filed under a different grade than its document", async () => {
    const { documentId, versionId } = ingested.get("grade-07-science.md")!;
    await assert.rejects(
      asService(() =>
        db.query(
          `insert into academic.content_chunks (document_id, version_id, board_code, grade_id, subject_id, chunk_index, content, content_sha256)
           values ($1, $2, 'CBSE', 10, (select id from academic.subjects where grade_id = 10 and code = 'SCI'), 999, 'x', $3)`,
          [documentId, versionId, sha256Hex("x")],
        ),
      ),
      /foreign key/,
    );
  });
});

describe("duplicates and versions", () => {
  test("rejects a second upload of the same file", async () => {
    const { file } = ingested.get("grade-10-science.md")!;
    await assert.rejects(upload(file), /DUPLICATE_UPLOAD/);
  });

  test("rejects the same content in a different file before embedding it", async () => {
    const entry = manifest.find((e) => e.source === "grade-10-science.md")!;
    const copy = await buildSampleFile(entry, { variant: "re-exported copy" });
    const version = await upload(copy);
    let embedded = 0;
    const result = await processContentVersion(version.id, deps(copy, { embedder: { ...fakeEmbedder, embedDocuments: async (t) => { embedded += t.length; return t.map(fakeEmbedding); } } }));
    assert.equal(result.status, "failed");
    assert.match((result as { error: string }).error, /Duplicate content/);
    assert.equal(embedded, 0, "no embedding cost for duplicates");
    const doc = await one<{ status: string; current_version_id: string | null }>("select status, current_version_id from academic.content_documents where id = $1", [version.document_id]);
    assert.deepEqual([doc.status, doc.current_version_id], ["failed", null]);
  });

  test("a new version replaces the old one in retrieval, and can be rolled back", async () => {
    const entry = manifest.find((e) => e.source === "grade-06-mathematics.md")!;
    const { documentId, versionId: v1 } = ingested.get("grade-06-mathematics.md")!;
    const updated = await buildSampleFile(entry, {
      transform: (pages) => [pages[0] + "\n\nThe Fibonacci sequence 1, 1, 2, 3, 5, 8 adds the two previous numbers to get the next one.", ...pages.slice(1)],
    });
    const v2 = await upload(updated, { documentId });
    assert.equal(v2.version_number, 2);
    assert.equal((await processContentVersion(v2.id, deps(updated))).status, "ready");

    const afterUpdate = await search(6, "Fibonacci sequence");
    assert.ok(afterUpdate.some((r) => r.content.includes("Fibonacci")));
    assert.ok((await search(6, "square numbers")).filter((r) => r.document_id === documentId).every((r) => r.version_id === v2.id));

    await asService(() => db.query("select academic.set_current_content_version($1, $2)", [documentId, v1]));
    assert.ok(!(await search(6, "Fibonacci sequence")).some((r) => r.content.includes("Fibonacci")));
    assert.ok((await search(6, "square numbers")).filter((r) => r.document_id === documentId).every((r) => r.version_id === v1));

    await asService(() => db.query("select academic.set_current_content_version($1, $2)", [documentId, v2.id]));
  });

  test("archived documents disappear from retrieval", async () => {
    const { documentId } = ingested.get("grade-09-mathematics.md")!;
    await db.query("update academic.content_documents set archived_at = now() where id = $1", [documentId]);
    assert.equal((await search(9, "polynomial degree")).length, 0);
    await db.query("update academic.content_documents set archived_at = null where id = $1", [documentId]);
    assert.ok((await search(9, "polynomial degree")).length > 0);
  });
});

describe("failures and retries", () => {
  test("an embedding failure marks the version failed with an error log, and a retry succeeds", async () => {
    const entry = manifest.find((e) => e.source === "grade-07-science.md")!;
    const file = await buildSampleFile(entry, { transform: (p) => [...p, "Chapter 3\nWeather\n\n3.1 Measuring Rainfall\n\nA rain gauge collects rain so we can measure how much fell in a day."] });
    const version = await upload(file);
    const broken: Embedder = { ...fakeEmbedder, embedDocuments: async () => { throw new Error("Voyage service unavailable (503)"); } };
    const failed = await processContentVersion(version.id, deps(file, { embedder: broken }));
    assert.deepEqual([failed.status, (failed as { stage: string }).stage], ["failed", "embed"]);

    const v = await one<{ status: string; error_message: string }>("select status, error_message from academic.content_versions where id = $1", [version.id]);
    assert.equal(v.status, "failed");
    assert.match(v.error_message, /503/);
    assert.equal((await rows("select id from academic.content_chunks where version_id = $1", [version.id])).length, 0);
    const errors = await rows<{ level: string; stage: string }>("select level, stage from academic.ingestion_logs where version_id = $1 and level = 'error'", [version.id]);
    assert.deepEqual(errors, [{ level: "error", stage: "embed" }]);

    const retried = await processContentVersion(version.id, deps(file));
    assert.equal(retried.status, "ready");
    assert.equal((await one<{ attempts: number }>("select attempts from academic.content_versions where id = $1", [version.id])).attempts, 2);
  });

  test("waits and retries when the embedding provider rate-limits", async () => {
    const entry = manifest.find((e) => e.source === "grade-09-mathematics.md")!;
    const file = await buildSampleFile(entry, { variant: "rate-limited", transform: (p) => [...p, "Chapter 3\nCoordinate Geometry\n\n3.1 The Cartesian Plane\n\nTwo number lines at right angles locate any point by an ordered pair."] });
    const version = await upload(file);
    let calls = 0;
    const waits: number[] = [];
    const limited: Embedder = {
      ...fakeEmbedder,
      embedDocuments: async (texts) => {
        calls++;
        if (calls <= 2) throw Object.assign(new Error("Status code: 429 rate limit"), { statusCode: 429 });
        return texts.map(fakeEmbedding);
      },
    };
    const result = await processContentVersion(version.id, deps(file, { embedder: limited, sleep: async (ms) => void waits.push(ms) }));
    assert.equal(result.status, "ready");
    assert.deepEqual(waits, [20_000, 40_000]);
    const warnings = await rows<{ message: string }>("select message from academic.ingestion_logs where version_id = $1 and level = 'warn' and stage = 'embed'", [version.id]);
    assert.equal(warnings.length, 2);
    assert.match(warnings[0].message, /Rate limited.*retrying batch 1 of 1 in 20 s/);
  });

  test("retries a timed-out embedding request instead of failing the upload", async () => {
    const entry = manifest.find((e) => e.source === "grade-06-mathematics.md")!;
    const file = await buildSampleFile(entry, { variant: "timeout", transform: (p) => [...p, "Chapter 3\nFractions\n\n3.1 Parts of a Whole\n\nA fraction names equal parts of one whole, like three quarters of a pizza."] });
    const version = await upload(file);
    let calls = 0;
    const flaky: Embedder = { ...fakeEmbedder, embedDocuments: async (texts) => { if (++calls === 1) throw new Error("timeout"); return texts.map(fakeEmbedding); } };
    const result = await processContentVersion(version.id, deps(file, { embedder: flaky, sleep: async () => {} }));
    assert.equal(result.status, "ready");
    const warning = await one<{ message: string }>("select message from academic.ingestion_logs where version_id = $1 and level = 'warn' and stage = 'embed'", [version.id]);
    assert.match(warning.message, /failed temporarily \(timeout\)/);
  });

  test("scanned pages without an OCR provider fail with a clear message", async () => {
    const entry = manifest.find((e) => e.source === "grade-08-science-scanned.md")!;
    const file = await buildSampleFile(entry, { variant: "no-ocr" });
    const version = await upload(file);
    const result = await processContentVersion(version.id, deps(file, { ocr: null }));
    assert.equal(result.status, "failed");
    assert.equal((result as { stage: string }).stage, "ocr");
    assert.match((result as { error: string }).error, /ANTHROPIC_API_KEY/);
  });

  test("a file that changed in storage after upload is rejected", async () => {
    const entry = manifest.find((e) => e.source === "grade-09-mathematics.md")!;
    const file = await buildSampleFile(entry, { variant: "tampered" });
    const version = await upload(file);
    const path = (await one<{ storage_path: string }>("select storage_path from academic.content_versions where id = $1", [version.id])).storage_path;
    files.set(path, new TextEncoder().encode("%PDF-1.7 something else"));
    const result = await processContentVersion(version.id, deps(file));
    assert.equal(result.status, "failed");
    assert.match((result as { error: string }).error, /hash mismatch/);
  });

  test("a running version cannot be started twice", async () => {
    const entry = manifest.find((e) => e.source === "grade-10-science.md")!;
    const file = await buildSampleFile(entry, { variant: "concurrency", transform: (p) => [...p, "Chapter 3\nLight\n\n3.1 Reflection\n\nA plane mirror forms an image as far behind it as the object is in front."] });
    const version = await upload(file);
    assert.ok(await repo.startVersion(version.id));
    assert.equal(await repo.startVersion(version.id), null);
    assert.equal((await processContentVersion(version.id, deps(file))).status, "skipped");
  });
});

describe("explanation videos", () => {
  const vtt = [
    "WEBVTT",
    "",
    "00:00:00.000 --> 00:00:06.000",
    "Hello! Today we learn how a push or a pull changes the motion of a ball.",
    "",
    "00:00:06.000 --> 00:00:30.000",
    "When you kick a football, your foot applies a force. The ball starts moving.",
    "",
    "00:01:10.000 --> 00:01:40.000",
    "Pressure is force acting on a unit area. A sharp knife has a tiny area, so it cuts easily with high pressure.",
    "",
  ].join("\n");
  const videoFile = (text: string): SampleFile => ({
    entry: { source: "video.vtt", format: "txt", gradeId: 8, subjectCode: "SCI", title: "Video: Force and pressure explained", documentType: "video", language: "en" } as SampleEntry,
    fileName: "force-and-pressure.vtt",
    mimeType: "text/vtt",
    bytes: new TextEncoder().encode(text),
    pageTexts: [],
  });

  test("a subtitle file becomes timed chunks in its chapter, and search returns the video link and moment", async () => {
    const chapter = await chapterFor(8, "SCI", 2);
    const file = videoFile(vtt);
    const version = await upload(file, { chapterId: chapter.id });
    await asService(() =>
      db.query("update academic.content_documents set media_url = $1 where id = $2", ["https://www.youtube.com/watch?v=abcdef123", version.document_id]),
    );
    const result = await processContentVersion(version.id, deps(file));
    assert.equal(result.status, "ready", JSON.stringify(result));

    const chunks = await rows<{ page_start: number | null; chapter_id: string; metadata: { start_seconds?: number } }>(
      "select page_start, chapter_id, metadata from academic.content_chunks where version_id = $1 order by chunk_index",
      [version.id],
    );
    assert.ok(chunks.length >= 1);
    assert.ok(chunks.every((c) => c.page_start === null && c.chapter_id === chapter.id), "videos have no pages and stay in their chapter");
    assert.equal(chunks[0].metadata.start_seconds, 0);

    const found = (await search(8, "sharp knife pressure area")) as unknown as { document_id: string; document_type: string; media_url: string; start_seconds: number }[];
    const hit = found.find((r) => r.document_id === version.document_id);
    assert.ok(hit, "the video is searchable in its grade");
    assert.equal(hit.document_type, "video");
    assert.equal(hit.media_url, "https://www.youtube.com/watch?v=abcdef123");
    assert.equal(typeof hit.start_seconds, "number");
    assert.equal((await search(7, "sharp knife pressure area")).some((r) => r.document_id === version.document_id), false, "never in another grade");
  });

  test("video links stay inside their class, and only admins can add them", async () => {
    const chapter = await chapterFor(8, "SCI", 2);
    const sci8 = await subjectId(8, "SCI");
    const sci7 = await subjectId(7, "SCI");
    const insert = (grade: number, subject: string) =>
      db.query(
        "insert into academic.video_links (grade_id, subject_id, chapter_id, title, url) values ($1, $2, $3, 'Pressure demo', 'https://youtu.be/abcdef1')",
        [grade, subject, chapter.id],
      );
    await assert.rejects(asService(() => insert(7, sci7)), /video_links_chapter_fkey/, "a class 8 chapter cannot be filed under class 7");
    await assert.rejects(asService(() => insert(7, sci8)), /video_links_subject_fkey/, "a class 8 subject cannot be filed under class 7");
    await asService(() => insert(8, sci8));
    await assert.rejects(asService(() => insert(8, sci8)), /video_links_unique_idx/, "the same link twice on one chapter");
    await assert.rejects(asUser(db, PARENT_A, () => db.query(
      "insert into academic.video_links (grade_id, subject_id, chapter_id, title, url) values (8, $1, $2, 'x', 'https://youtu.be/zzzzzz1')", [sci8, chapter.id],
    )), /row-level security/);
    const seen = (await asUser(db, PARENT_A, () => db.query("select title from academic.video_links"))) as { rows: { title: string }[] };
    assert.deepEqual(seen.rows.map((r) => r.title), ["Pressure demo"], "signed-in users can read active links");
    await assert.rejects(asService(() => db.query(
      "insert into academic.video_links (grade_id, subject_id, chapter_id, title, url) values (8, $1, $2, 'bad', 'javascript:alert(1)')", [sci8, chapter.id],
    )), /video_links_url_check/);
  });

  test("only https video links are accepted", async () => {
    const version = (await rows<{ document_id: string }>("select document_id from academic.content_versions limit 1"))[0];
    await assert.rejects(
      asService(() => db.query("update academic.content_documents set media_url = 'javascript:alert(1)' where id = $1", [version.document_id])),
      /media_url_check/,
    );
  });
});

describe("access control", () => {
  test("only administrators can see versions, logs and original files", async () => {
    await db.query(
      "insert into storage.objects (bucket_id, name, owner) values ('academic-content', 'CBSE/grade-7/sci/test/original.pdf', null)",
    );
    await asUser(db, PARENT_A, async () => {
      assert.equal((await rows("select * from academic.content_versions")).length, 0);
      assert.equal((await rows("select * from academic.ingestion_logs")).length, 0);
      assert.equal((await rows("select * from storage.objects where bucket_id = 'academic-content'")).length, 0);
    });
    await asUser(db, ADMIN, async () => {
      assert.ok((await rows("select * from academic.content_versions")).length > 0);
      assert.ok((await rows("select * from academic.ingestion_logs")).length > 0);
      assert.equal((await rows("select * from storage.objects where bucket_id = 'academic-content'")).length, 1);
    });
  });

  test("signed-in users can search published content but not run the pipeline", async () => {
    await asUser(db, PARENT_A, async () => {
      const results = await search(7, "thermometer temperature");
      assert.ok(results.length > 0 && results.every((r) => r.grade_id === 7));
      // Unpublished (failed) documents and old versions are invisible.
      assert.equal((await rows("select id from academic.content_documents where status <> 'ready'")).length, 0);
      for (const fn of [
        "academic.start_content_version(gen_random_uuid())",
        "academic.fail_content_version(gen_random_uuid(), 'x', 'y')",
        "academic.set_current_content_version(gen_random_uuid(), gen_random_uuid())",
      ]) {
        await assert.rejects(db.query(`select ${fn}`), /permission denied/, fn);
      }
      await assert.rejects(db.query("insert into public.platform_admins (user_id) values ($1)", [PARENT_A]), /permission denied|row-level security/);
    });
  });

  test("signed-out visitors cannot search", async () => {
    await asUser(db, null, async () => {
      await assert.rejects(search(7, "heat"), /permission denied/);
    });
  });
});

// Bulk ingestion from a manifest, using the same pipeline as the admin screen.
//
//   npm run content:ingest                        # the sample content (grades 6-10)
//   npm run content:ingest -- --manifest path/to/manifest.json
//
// A manifest lists documents; each has either "source" (a sample built from
// content/samples) or "file" (a path to a real PDF/DOCX/TXT, relative to the
// manifest). Needs NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY and
// VOYAGE_API_KEY (+ ANTHROPIC_API_KEY for scanned files) in .env.local.
// Only ingest content you are authorised to use.

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import nextEnv from "@next/env";
import { buildSampleFile, samplesDir, type SampleEntry } from "./samples.mjs";

nextEnv.loadEnvConfig(process.cwd());

const { runContentIngestion } = await import("../../src/features/content/ingestion/run");
const { CONTENT_BUCKET } = await import("../../src/features/content/ingestion/supabase-repository");
const { sha256Hex } = await import("../../src/features/content/ingestion/text");
const { contentStoragePath } = await import("../../src/features/content/schema");
const { createAdminClient } = await import("../../src/lib/supabase/admin");

interface ManifestEntry extends Partial<SampleEntry> {
  file?: string;
  gradeId: number;
  subjectCode: string;
  title: string;
  source?: string;
  sourceName?: string;
  license?: string;
}

const MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

const manifestArg = process.argv.indexOf("--manifest");
const manifestPath = manifestArg > 0 ? path.resolve(process.argv[manifestArg + 1]) : path.join(samplesDir, "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as { documents: ManifestEntry[] };

const admin = createAdminClient();
const academic = admin.schema("academic");
let failures = 0;

for (const entry of manifest.documents) {
  const label = `Class ${entry.gradeId} ${entry.subjectCode} · ${entry.title}`;
  let bytes: Uint8Array;
  let fileName: string;
  let mimeType: string;
  if (entry.file) {
    const filePath = path.resolve(path.dirname(manifestPath), entry.file);
    bytes = new Uint8Array(await readFile(filePath));
    fileName = path.basename(filePath);
    mimeType = MIME[path.extname(filePath).toLowerCase()] ?? "";
  } else {
    const sample = await buildSampleFile(entry as SampleEntry);
    ({ bytes, fileName, mimeType } = sample);
  }
  if (!mimeType) {
    console.error(`✖ ${label}: unsupported file type`);
    failures++;
    continue;
  }

  const sha256 = sha256Hex(bytes);
  const { data: existing } = await academic.from("content_versions").select("document_id, version_number").eq("file_sha256", sha256).neq("status", "failed").maybeSingle();
  if (existing) {
    console.log(`• ${label}: already ingested (document ${existing.document_id}, v${existing.version_number}), skipped`);
    continue;
  }

  const { data: subject } = await academic.from("subjects").select("id, code").eq("grade_id", entry.gradeId).eq("code", entry.subjectCode).eq("board_code", "CBSE").single();
  if (!subject) {
    console.error(`✖ ${label}: no CBSE subject ${entry.subjectCode} for grade ${entry.gradeId}`);
    failures++;
    continue;
  }
  let chapterId: string | null = null;
  if (entry.chapter) {
    await academic.from("chapters").upsert({ subject_id: subject.id, chapter_number: entry.chapter.number, title: entry.chapter.title }, { onConflict: "subject_id,chapter_number", ignoreDuplicates: true });
    const { data: chapter } = await academic.from("chapters").select("id").eq("subject_id", subject.id).eq("chapter_number", entry.chapter.number).single();
    chapterId = chapter?.id ?? null;
  }

  const versionId = randomUUID();
  const storagePath = contentStoragePath("CBSE", entry.gradeId, subject.code, versionId, fileName);
  const { error: uploadError } = await admin.storage.from(CONTENT_BUCKET).upload(storagePath, bytes, { contentType: mimeType });
  if (uploadError) {
    console.error(`✖ ${label}: upload failed: ${uploadError.message}`);
    failures++;
    continue;
  }

  const { error: registerError } = await academic.rpc("register_content_version", {
    p_version_id: versionId,
    p_document_id: null as unknown as string,
    p_document: {
      board_code: "CBSE",
      grade_id: entry.gradeId,
      subject_id: subject.id,
      chapter_id: chapterId,
      title: entry.title,
      document_type: entry.documentType ?? "textbook",
      language: entry.language ?? "en",
      source: entry.sourceName ?? (entry.file ? "Bulk import" : "AI Learning Companion sample content"),
      license: entry.license ?? (entry.file ? "" : "Original test content written for this project"),
    },
    p_file: { storage_path: storagePath, file_name: fileName, mime_type: mimeType, size_bytes: bytes.byteLength, sha256, change_note: "Bulk import" },
    p_uploaded_by: null as unknown as string,
  });
  if (registerError) {
    await admin.storage.from(CONTENT_BUCKET).remove([storagePath]);
    console.error(`✖ ${label}: ${registerError.message}`);
    failures++;
    continue;
  }

  process.stdout.write(`… ${label}: processing\r`);
  const result = await runContentIngestion(versionId);
  if (result.status === "ready") {
    console.log(`✔ ${label}: ${result.chunkCount} chunks, ${result.pageCount} pages${result.ocrPageCount ? ` (${result.ocrPageCount} OCR)` : ""}`);
  } else {
    failures++;
    console.error(`✖ ${label}: ${result.status === "failed" ? `${result.stage}: ${result.error}` : result.reason}`);
  }
}

console.log(failures ? `\n${failures} document(s) failed. See /admin/content for logs.` : "\nAll documents processed.");
process.exit(failures ? 1 : 0);

# Central CBSE knowledge repository

Shared academic content for grades 6–10 that every child's tutor draws on. Platform administrators upload it; the pipeline turns it into searchable, curriculum-tagged chunks; retrieval always stays inside one grade.

```
Board (CBSE) → Grade (6–10) → Subject → Chapter → Topic → content chunks
```

## How a file becomes searchable

```
Admin (/admin/content/upload)
  │ 1. browser hashes the file (SHA-256)
  │ 2. prepareContentUpload  ── admin check, validation, duplicate-file check ──► signed upload URL
  │ 3. browser uploads straight to the private `academic-content` bucket
  │ 4. finalizeContentUpload ── re-hash on the server, file-signature check,
  │                             register document + version, start processing (after())
  ▼
Pipeline (src/features/content/ingestion/pipeline.ts), one version at a time
  extract    PDF text per page (unpdf) · DOCX (mammoth) · TXT/MD · images
  ocr        pages with no text layer → Claude (native PDF/image input), 10 pages per request
  clean      NFC, de-hyphenation, running headers/footers and page numbers removed
  duplicate  same text as another published version? stop before paying for embeddings
  structure  "Chapter 3", "Unit IV", "अध्याय 2", "3.2 Topic title" → chapter/topic of every paragraph
  chunk      ~400 tokens (max 600), never across a topic, 60-token overlap, page range kept
  embed      Voyage AI (voyage-4, 1024 dims) on "CBSE Class 7 · Science · Chapter 1 › 1.1 … + text"
  store      chunks → academic.content_chunks; version becomes "current"
```

Every step writes to `academic.ingestion_logs` (info / warn / error), shown on the document page. A failed version keeps its error and stage and can be retried; nothing it produced is visible.

## Data model (migration `20261128001100_content_repository.sql`)

| Table | Purpose |
| --- | --- |
| `academic.boards` | CBSE today; subjects belong to a board **and** a grade |
| `academic.content_documents` | Logical document (e.g. "Class 8 Science textbook"), optionally scoped to one chapter/topic. `current_version_id` points at the live version |
| `academic.content_versions` | One row per uploaded file: storage path, SHA-256, status, stage, pages, OCR pages, chunk count, error |
| `academic.content_chunks` | Text of one version with `board_code`, `grade_id`, `subject_id`, `chapter_id`, `topic_id`, `page_start/end`, `heading`, `embedding vector(1024)` and a keyword index (`fts`) |
| `academic.ingestion_logs` | Processing log per version |
| `public.platform_admins` | Who may manage the repository |

### Grade isolation is enforced by the database

- Composite foreign keys make it impossible to store a chunk whose board/grade/subject differs from its document, a chapter from another subject, or a topic from another chapter.
- `academic.search_content(p_grade_id, …)` raises an error without a grade and filters on it before ranking. Similarity is computed exactly inside that scope (no approximate index scan that could drop matches).
- `academic.get_chapter_content(p_grade_id, p_chapter_id)` returns nothing if the chapter is not in that grade.
- For children, `retrieveForChild(childId, …)` in `src/features/content/retrieval.ts` takes the grade and board from the child's profile, never from the request.

### Versioning and duplicates

- Uploading a new version keeps the current one live until the new one is ready; any ready version can be made current again (rollback).
- Retrieval reads only each document's current version of non-archived documents.
- The same file bytes can exist once (unique index on `file_sha256`, failed attempts excepted). The same *text* in a different file (e.g. a re-exported PDF) is rejected after extraction, before embedding.

### Access

| Who | Can |
| --- | --- |
| Platform admin | Upload, retry, switch versions, archive (server actions check `requireAdmin()`); read versions, logs and original files |
| Signed-in parent/child | Search and read **published** chunks of current versions only |
| Signed-out | Nothing |

Original files are private: only admins can read them (via short-lived signed links). Pipeline functions are executable by the service role only.

## Searching

`search_content` combines vector similarity and keyword rank (reciprocal rank fusion). Without `VOYAGE_API_KEY` it falls back to keyword-only search. Filters: grade (required), board, subject, chapter, topic. Results carry the chapter, topic, heading and page range so answers can cite them.

When a child picks a chapter to study, `get_chapter_content` returns that chapter's chunks in reading order.

Try both at **/admin/content/search**.

## Operating it

```bash
npm run admin:grant -- you@example.com   # make an existing user a platform admin
npm run content:samples                  # build sample PDFs into content/samples/dist
npm run content:ingest                   # ingest the samples for grades 6–10 into the linked Supabase
npm run content:ingest -- --manifest my-content/manifest.json
npm run test:content                     # pipeline tests (no network or keys needed)
```

A manifest lists documents with `gradeId`, `subjectCode` (`ENG`, `HIN`, `MATH`, `SCI`, `SST`), `title`, optional `chapter: { number, title }` for a single-chapter file, and either `file` (path to a PDF/DOCX/TXT/image) or `source` (a sample). See `content/samples/manifest.json`.

Required keys: `SUPABASE_SECRET_KEY` (server-side storage and database writes), `VOYAGE_API_KEY` (embeddings), and `ANTHROPIC_API_KEY` for scanned pages.

**Only upload content you are authorised to use.** The upload form records a source and licence for every document and requires an authorisation confirmation. The sample content in `content/samples` was written for this project and is not textbook text.

## Limits and known gaps

- Files up to 100 MB. Processing runs in the request's `after()` with `maxDuration = 300` s; very large scanned books should be split by chapter. A version stuck in "processing" for 15 minutes can be retried.
- Chapter/topic detection relies on numbered headings. Books without them are stored at subject level (a warning is logged); upload them per chapter instead.
- Word documents and unpaged text files have no page references.
- Existing chapter and topic titles are never overwritten by a document; edit the curriculum directly if a title is wrong.

-- =============================================================================
-- 2300 Study materials (parents)
--
-- Parents add their child's own material to family_documents: school PDFs,
-- photos of the child's notebook, Word files, and links to reference books.
-- Each item can belong to a subject and chapter, and/or a group such as
-- "Unit test 1". The server reads the text (PDF text, or AI reading of photos)
-- into family_document_chunks, which Homework help and test papers search.
-- =============================================================================

alter table public.family_documents
  -- A link instead of (or as well as) a file, e.g. a reference book.
  add column source_url text check (source_url ~ '^https?://' and char_length(source_url) <= 1000),
  -- Several files make one item (a notebook photographed page by page).
  add column file_paths text[] not null default '{}' check (cardinality(file_paths) <= 20),
  -- A group the parent chooses, e.g. "Unit test 1".
  add column collection text check (char_length(collection) between 1 and 60),
  add column note text check (char_length(note) <= 500),
  add constraint family_documents_has_content check (storage_path is not null or source_url is not null or cardinality(file_paths) > 0);

create index family_documents_collection_idx on public.family_documents (child_id, collection) where collection is not null;

-- Keyword search over what was read from each document.
alter table public.family_document_chunks
  add column fts tsvector generated always as (to_tsvector('english', content)) stored;
create index family_document_chunks_fts_idx on public.family_document_chunks using gin (fts);

-- Notebook photos from iPhones and Macs are often HEIC.
update storage.buckets
set allowed_mime_types = allowed_mime_types || array['image/heic', 'image/heif']
where id = 'family-files' and not ('image/heic' = any (allowed_mime_types));

-- Test papers remember which materials they were written from (for "Write a different paper").
alter table public.subjective_tests
  add column material_ids uuid[] not null default '{}' check (cardinality(material_ids) <= 30);

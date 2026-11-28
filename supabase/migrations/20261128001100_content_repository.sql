-- =============================================================================
-- 1100 Central CBSE knowledge repository: admin-managed ingestion
--
-- Hierarchy: board -> grade -> subject -> chapter -> topic -> content chunk.
--
--   academic.boards            CBSE today; other boards later
--   academic.subjects          now belong to a board AND a grade
--   academic.content_documents a logical document (e.g. "Class 8 Science textbook")
--   academic.content_versions  each uploaded file; one version is "current"
--   academic.content_chunks    searchable text of ONE version, with page refs
--   academic.ingestion_logs    per-version processing log (info/warn/error)
--   public.platform_admins     who may manage the repository
--
-- Grade isolation is structural: chunks carry board/grade/subject/chapter/topic,
-- and composite foreign keys make it impossible to store a chunk whose grade or
-- subject differs from its document, or a chapter from another subject.
-- Retrieval functions require a grade and only read each document's current
-- version.
-- =============================================================================

-- Refuse to run over chunks created by the earlier (unversioned) model.
do $$
begin
  if exists (select 1 from academic.content_chunks) or exists (select 1 from academic.content_documents) then
    raise exception 'academic.content_documents/content_chunks must be empty before migration 1100. Re-ingest content after migrating.';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Platform administrators
-- -----------------------------------------------------------------------------
create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text,
  granted_at timestamptz not null default now()
);

alter table public.platform_admins enable row level security;

create policy "Users can see their own admin grant" on public.platform_admins
  for select to authenticated using (user_id = (select auth.uid()));

-- Grants are made by trusted code only (service role / SQL editor / npm run admin:grant).
revoke insert, update, delete, truncate on public.platform_admins from authenticated, anon;
grant select on public.platform_admins to authenticated;
grant all on public.platform_admins to service_role;

create function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins where user_id = (select auth.uid()));
$$;

revoke all on function private.is_platform_admin from public, anon;
grant execute on function private.is_platform_admin to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Boards, and subjects scoped to board + grade
-- -----------------------------------------------------------------------------
create table academic.boards (
  code text primary key check (code ~ '^[A-Z][A-Z0-9_]{1,15}$'),
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into academic.boards (code, name) values ('CBSE', 'Central Board of Secondary Education');

alter table academic.subjects
  add column board_code text not null default 'CBSE' references academic.boards (code) on delete restrict;

alter table academic.subjects drop constraint subjects_grade_id_code_key;
alter table academic.subjects add constraint subjects_board_grade_code_key unique (board_code, grade_id, code);

-- Targets for the composite foreign keys below.
alter table academic.subjects add constraint subjects_id_grade_board_key unique (id, grade_id, board_code);
alter table academic.chapters add constraint chapters_id_subject_key unique (id, subject_id);
alter table academic.topics add constraint topics_id_chapter_key unique (id, chapter_id);

-- -----------------------------------------------------------------------------
-- Documents (logical) -> versions (uploaded files)
-- -----------------------------------------------------------------------------
alter table academic.content_documents drop constraint content_documents_subject_id_fkey;
alter table academic.content_documents drop constraint content_documents_chapter_id_fkey;
alter table academic.content_documents drop constraint content_documents_topic_id_fkey;

alter table academic.content_documents
  add column board_code text not null default 'CBSE',
  add column grade_id smallint not null,
  add column description text,
  add column current_version_id uuid,
  add column created_by uuid references auth.users (id) on delete set null,
  add column archived_at timestamptz,
  alter column subject_id set not null,
  add constraint content_documents_subject_fkey foreign key (subject_id, grade_id, board_code)
    references academic.subjects (id, grade_id, board_code) on delete restrict,
  add constraint content_documents_chapter_fkey foreign key (chapter_id, subject_id)
    references academic.chapters (id, subject_id) on delete set null (chapter_id),
  add constraint content_documents_topic_fkey foreign key (topic_id, chapter_id)
    references academic.topics (id, chapter_id) on delete set null (topic_id),
  add constraint content_documents_topic_needs_chapter check (topic_id is null or chapter_id is not null),
  add constraint content_documents_title_length check (char_length(title) between 3 and 200),
  add constraint content_documents_scope_key unique (id, grade_id, subject_id, board_code);

create index content_documents_scope_idx on academic.content_documents (board_code, grade_id, subject_id);

create table academic.content_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references academic.content_documents (id) on delete cascade,
  version_number integer not null check (version_number > 0),
  status public.processing_status not null default 'pending',
  -- Last pipeline stage reached: queued, extract, ocr, structure, chunk, embed, store, done.
  stage text not null default 'queued',
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 255),
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  text_sha256 text check (text_sha256 ~ '^[0-9a-f]{64}$'),
  page_count integer check (page_count >= 0),
  ocr_page_count integer not null default 0 check (ocr_page_count >= 0),
  chunk_count integer not null default 0 check (chunk_count >= 0),
  token_count integer check (token_count >= 0),
  embedding_model text,
  change_note text,
  error_message text,
  attempts integer not null default 0,
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (document_id, version_number),
  unique (id, document_id)
);

-- Duplicate prevention: the same file bytes can exist only once (failed attempts excepted).
create unique index content_versions_file_sha256_key on academic.content_versions (file_sha256)
  where status <> 'failed';
create index content_versions_text_sha256_idx on academic.content_versions (text_sha256)
  where text_sha256 is not null;
create index content_versions_status_idx on academic.content_versions (status, updated_at);

create trigger set_updated_at before update on academic.content_versions
  for each row execute function private.set_updated_at();

alter table academic.content_documents
  add constraint content_documents_current_version_fkey foreign key (current_version_id, id)
    references academic.content_versions (id, document_id) on delete set null (current_version_id);

-- -----------------------------------------------------------------------------
-- Chunks: one row per searchable passage of one version
-- -----------------------------------------------------------------------------
alter table academic.content_chunks drop constraint content_chunks_topic_id_fkey;
alter table academic.content_chunks drop constraint content_chunks_document_id_chunk_index_key;

alter table academic.content_chunks
  add column version_id uuid not null,
  add column board_code text not null,
  add column grade_id smallint not null,
  add column subject_id uuid not null,
  add column chapter_id uuid,
  add column heading text,
  add column page_start integer check (page_start > 0),
  add column page_end integer,
  add column content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  add column fts tsvector generated always as (
    to_tsvector('simple', coalesce(heading, '') || ' ' || content)
  ) stored,
  add constraint content_chunks_pages_ordered check (page_end is null or page_end >= page_start),
  add constraint content_chunks_topic_needs_chapter check (topic_id is null or chapter_id is not null),
  add constraint content_chunks_version_fkey foreign key (version_id, document_id)
    references academic.content_versions (id, document_id) on delete cascade,
  add constraint content_chunks_document_scope_fkey foreign key (document_id, grade_id, subject_id, board_code)
    references academic.content_documents (id, grade_id, subject_id, board_code) on delete cascade,
  add constraint content_chunks_chapter_fkey foreign key (chapter_id, subject_id)
    references academic.chapters (id, subject_id) on delete set null (chapter_id),
  add constraint content_chunks_topic_fkey foreign key (topic_id, chapter_id)
    references academic.topics (id, chapter_id) on delete set null (topic_id),
  add constraint content_chunks_version_index_key unique (version_id, chunk_index);

create index content_chunks_scope_idx on academic.content_chunks (grade_id, board_code, subject_id, chapter_id);
create index content_chunks_version_idx on academic.content_chunks (version_id, chunk_index);
create index content_chunks_fts_idx on academic.content_chunks using gin (fts);

-- -----------------------------------------------------------------------------
-- Ingestion log
-- -----------------------------------------------------------------------------
create table academic.ingestion_logs (
  id bigint generated always as identity primary key,
  version_id uuid not null references academic.content_versions (id) on delete cascade,
  level text not null check (level in ('info', 'warn', 'error')),
  stage text not null,
  message text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index ingestion_logs_version_idx on academic.ingestion_logs (version_id, id);

-- -----------------------------------------------------------------------------
-- Pipeline functions (service role only; the app checks admin rights first)
-- -----------------------------------------------------------------------------

-- Creates the document (when p_document_id is null) and its next version.
-- Raises DUPLICATE_UPLOAD:<document_id>:<version_number> when the file already exists.
create function academic.register_content_version(
  p_version_id uuid,
  p_document_id uuid,
  p_document jsonb,
  p_file jsonb,
  p_uploaded_by uuid
)
returns academic.content_versions
language plpgsql
set search_path = ''
as $$
declare
  doc academic.content_documents;
  dup record;
  next_number integer;
  result academic.content_versions;
begin
  select v.document_id, v.version_number into dup
  from academic.content_versions v
  where v.file_sha256 = p_file ->> 'sha256' and v.status <> 'failed'
  limit 1;
  if found then
    raise exception 'DUPLICATE_UPLOAD:%:%', dup.document_id, dup.version_number using errcode = '23505';
  end if;

  if p_document_id is null then
    insert into academic.content_documents
      (board_code, grade_id, subject_id, chapter_id, topic_id, title, description, document_type,
       mime_type, language, source, license, status, created_by)
    values (
      coalesce(p_document ->> 'board_code', 'CBSE'),
      (p_document ->> 'grade_id')::smallint,
      (p_document ->> 'subject_id')::uuid,
      nullif(p_document ->> 'chapter_id', '')::uuid,
      nullif(p_document ->> 'topic_id', '')::uuid,
      p_document ->> 'title',
      nullif(p_document ->> 'description', ''),
      coalesce(p_document ->> 'document_type', 'textbook')::public.document_type,
      p_file ->> 'mime_type',
      coalesce(p_document ->> 'language', 'en'),
      nullif(p_document ->> 'source', ''),
      nullif(p_document ->> 'license', ''),
      'pending',
      p_uploaded_by
    )
    returning * into doc;
  else
    select * into doc from academic.content_documents where id = p_document_id for update;
    if not found then
      raise exception 'Document % not found', p_document_id using errcode = 'P0002';
    end if;
  end if;

  select coalesce(max(version_number), 0) + 1 into next_number
  from academic.content_versions where document_id = doc.id;

  insert into academic.content_versions
    (id, document_id, version_number, storage_path, file_name, mime_type, size_bytes, file_sha256, change_note, uploaded_by)
  values (
    p_version_id, doc.id, next_number,
    p_file ->> 'storage_path', p_file ->> 'file_name', p_file ->> 'mime_type',
    (p_file ->> 'size_bytes')::bigint, p_file ->> 'sha256',
    nullif(p_file ->> 'change_note', ''), p_uploaded_by
  )
  returning * into result;

  -- A document with no usable version yet reflects its newest upload.
  update academic.content_documents
  set status = case when current_version_id is null then 'pending'::public.processing_status else status end
  where id = doc.id;

  return result;
end;
$$;

-- Claims a version for processing. Pending/failed versions, or ones stuck in
-- processing for 15 minutes, can be (re)started. Returns null if busy or done.
create function academic.start_content_version(p_version_id uuid)
returns academic.content_versions
language plpgsql
set search_path = ''
as $$
declare
  result academic.content_versions;
begin
  update academic.content_versions
  set status = 'processing', stage = 'extract', attempts = attempts + 1,
      started_at = now(), completed_at = null, error_message = null
  where id = p_version_id
    and (status in ('pending', 'failed')
         or (status = 'processing' and started_at < now() - interval '15 minutes'))
  returning * into result;

  if result.id is null then
    return null;
  end if;

  -- Retries start clean.
  delete from academic.content_chunks where version_id = p_version_id;

  update academic.content_documents
  set status = 'processing'
  where id = result.document_id and current_version_id is null;

  return result;
end;
$$;

create function academic.set_content_version_stage(p_version_id uuid, p_stage text)
returns void
language sql
set search_path = ''
as $$
  update academic.content_versions set stage = p_stage where id = p_version_id and status = 'processing';
$$;

-- Ensures chapters/topics named in the document exist under its subject and
-- returns their ids: {"chapters": {"3": uuid}, "topics": {"3.2": uuid}}.
-- Existing titles are never overwritten.
-- p_outline: [{"number": 3, "title": "...", "topics": [{"number": 2, "title": "..."}]}]
create function academic.ensure_content_outline(p_version_id uuid, p_outline jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  doc academic.content_documents;
  ch jsonb;
  tp jsonb;
  chapter_uuid uuid;
  topic_uuid uuid;
  chapters jsonb := '{}'::jsonb;
  topics jsonb := '{}'::jsonb;
begin
  select d.* into doc
  from academic.content_documents d
  join academic.content_versions v on v.document_id = d.id
  where v.id = p_version_id;
  if not found then
    raise exception 'Version % not found', p_version_id using errcode = 'P0002';
  end if;

  for ch in select * from jsonb_array_elements(coalesce(p_outline, '[]'::jsonb)) loop
    insert into academic.chapters (subject_id, chapter_number, title)
    values (doc.subject_id, (ch ->> 'number')::smallint, coalesce(nullif(ch ->> 'title', ''), 'Chapter ' || (ch ->> 'number')))
    on conflict (subject_id, chapter_number) do nothing;

    select id into chapter_uuid from academic.chapters
    where subject_id = doc.subject_id and chapter_number = (ch ->> 'number')::smallint;
    chapters := chapters || jsonb_build_object(ch ->> 'number', chapter_uuid);

    for tp in select * from jsonb_array_elements(coalesce(ch -> 'topics', '[]'::jsonb)) loop
      insert into academic.topics (chapter_id, topic_number, title)
      values (chapter_uuid, (tp ->> 'number')::smallint, coalesce(nullif(tp ->> 'title', ''), 'Topic ' || (tp ->> 'number')))
      on conflict (chapter_id, topic_number) do nothing;

      select id into topic_uuid from academic.topics
      where chapter_id = chapter_uuid and topic_number = (tp ->> 'number')::smallint;
      topics := topics || jsonb_build_object((ch ->> 'number') || '.' || (tp ->> 'number'), topic_uuid);
    end loop;
  end loop;

  return jsonb_build_object('chapters', chapters, 'topics', topics);
end;
$$;

-- Marks a processed version ready and makes it the document's current version.
-- Raises DUPLICATE_CONTENT:<document_id>:<version_number> when another ready
-- version already has exactly the same extracted text.
create function academic.complete_content_version(p_version_id uuid, p_stats jsonb)
returns academic.content_versions
language plpgsql
set search_path = ''
as $$
declare
  v academic.content_versions;
  dup record;
  chunks integer;
  result academic.content_versions;
begin
  select * into v from academic.content_versions where id = p_version_id for update;
  if not found or v.status <> 'processing' then
    raise exception 'Version % is not processing', p_version_id using errcode = '55000';
  end if;

  select o.document_id, o.version_number into dup
  from academic.content_versions o
  where o.text_sha256 = p_stats ->> 'text_sha256' and o.status = 'ready' and o.id <> p_version_id
  limit 1;
  if found then
    raise exception 'DUPLICATE_CONTENT:%:%', dup.document_id, dup.version_number using errcode = '23505';
  end if;

  select count(*) into chunks from academic.content_chunks where version_id = p_version_id;
  if chunks = 0 then
    raise exception 'Version % has no chunks', p_version_id using errcode = '55000';
  end if;

  update academic.content_versions
  set status = 'ready', stage = 'done', completed_at = now(), error_message = null,
      text_sha256 = p_stats ->> 'text_sha256',
      page_count = (p_stats ->> 'page_count')::integer,
      ocr_page_count = coalesce((p_stats ->> 'ocr_page_count')::integer, 0),
      chunk_count = chunks,
      token_count = (p_stats ->> 'token_count')::integer,
      embedding_model = nullif(p_stats ->> 'embedding_model', '')
  where id = p_version_id
  returning * into result;

  update academic.content_documents
  set current_version_id = p_version_id, status = 'ready'
  where id = v.document_id;

  return result;
end;
$$;

create function academic.fail_content_version(p_version_id uuid, p_stage text, p_message text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  doc_id uuid;
begin
  update academic.content_versions
  set status = 'failed', stage = p_stage, error_message = left(p_message, 2000), completed_at = now()
  where id = p_version_id
  returning document_id into doc_id;

  delete from academic.content_chunks where version_id = p_version_id;

  update academic.content_documents
  set status = 'failed'
  where id = doc_id and current_version_id is null;
end;
$$;

-- Rolls a document forward or back to any of its ready versions.
create function academic.set_current_content_version(p_document_id uuid, p_version_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from academic.content_versions
    where id = p_version_id and document_id = p_document_id and status = 'ready'
  ) then
    raise exception 'Only a ready version of this document can be made current' using errcode = '22023';
  end if;
  update academic.content_documents
  set current_version_id = p_version_id, status = 'ready'
  where id = p_document_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Retrieval (grade is mandatory; only current versions of active documents)
-- -----------------------------------------------------------------------------
drop function academic.match_content_chunks;

-- Hybrid search: vector similarity (exact, within the filtered scope) fused with
-- keyword rank using reciprocal rank fusion. Either input may be null:
-- keyword-only works without an embedding provider.
create function academic.search_content(
  p_grade_id smallint,
  query_embedding extensions.vector(1024) default null,
  query_text text default null,
  p_board_code text default 'CBSE',
  p_subject_id uuid default null,
  p_chapter_id uuid default null,
  p_topic_id uuid default null,
  match_count integer default 8,
  min_similarity double precision default 0
)
returns table (
  chunk_id uuid,
  document_id uuid,
  version_id uuid,
  document_title text,
  board_code text,
  grade_id smallint,
  subject_id uuid,
  subject_name text,
  chapter_id uuid,
  chapter_number smallint,
  chapter_title text,
  topic_id uuid,
  topic_number smallint,
  topic_title text,
  heading text,
  page_start integer,
  page_end integer,
  content text,
  similarity double precision,
  keyword_rank real,
  score double precision
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  tsq tsquery;
begin
  if p_grade_id is null then
    raise exception 'A grade is required to search academic content' using errcode = '22004';
  end if;
  if query_embedding is null and coalesce(btrim(query_text), '') = '' then
    raise exception 'Provide a query embedding or query text' using errcode = '22004';
  end if;
  if coalesce(btrim(query_text), '') <> '' then
    tsq := websearch_to_tsquery('simple', query_text);
  end if;

  return query
  with scoped as materialized (
    -- Materialized so similarity is computed exactly inside the grade scope
    -- (an approximate index scan with filters could silently drop matches).
    select c.id, c.embedding, c.fts
    from academic.content_chunks c
    join academic.content_documents d on d.id = c.document_id and d.current_version_id = c.version_id
    where c.grade_id = p_grade_id
      and c.board_code = p_board_code
      and d.status = 'ready'
      and d.archived_at is null
      and (p_subject_id is null or c.subject_id = p_subject_id)
      and (p_chapter_id is null or c.chapter_id = p_chapter_id)
      and (p_topic_id is null or c.topic_id = p_topic_id)
  ),
  vec as (
    select s.id,
           1 - (s.embedding operator(extensions.<=>) query_embedding) as sim,
           row_number() over (order by s.embedding operator(extensions.<=>) query_embedding) as r
    from scoped s
    where query_embedding is not null and s.embedding is not null
    order by s.embedding operator(extensions.<=>) query_embedding
    limit 50
  ),
  kw as (
    select s.id, ts_rank(s.fts, tsq) as kr, row_number() over (order by ts_rank(s.fts, tsq) desc) as r
    from scoped s
    where tsq is not null and s.fts @@ tsq
    order by ts_rank(s.fts, tsq) desc
    limit 50
  ),
  fused as (
    select coalesce(v.id, k.id) as id, v.sim, k.kr,
           coalesce(1.0 / (60 + v.r), 0) + coalesce(1.0 / (60 + k.r), 0) as score
    from vec v
    full join kw k on k.id = v.id
    where v.sim is null or v.sim >= min_similarity
  )
  select c.id, c.document_id, c.version_id, d.title, c.board_code, c.grade_id, c.subject_id, s.name,
         c.chapter_id, ch.chapter_number, ch.title, c.topic_id, t.topic_number, t.title,
         c.heading, c.page_start, c.page_end, c.content, f.sim, f.kr, f.score::double precision
  from fused f
  join academic.content_chunks c on c.id = f.id
  join academic.content_documents d on d.id = c.document_id
  join academic.subjects s on s.id = c.subject_id
  left join academic.chapters ch on ch.id = c.chapter_id
  left join academic.topics t on t.id = c.topic_id
  order by f.score desc, f.sim desc nulls last
  limit least(greatest(match_count, 1), 50);
end;
$$;

-- Exact chapter (or topic) content in reading order, for "study chapter N".
-- The grade must match the chapter's subject, so a wrong-grade request gets nothing.
create function academic.get_chapter_content(
  p_grade_id smallint,
  p_chapter_id uuid,
  p_topic_id uuid default null,
  p_board_code text default 'CBSE'
)
returns table (
  chunk_id uuid,
  document_id uuid,
  document_title text,
  chunk_index integer,
  chapter_number smallint,
  chapter_title text,
  topic_id uuid,
  topic_number smallint,
  topic_title text,
  heading text,
  page_start integer,
  page_end integer,
  content text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if p_grade_id is null or p_chapter_id is null then
    raise exception 'A grade and chapter are required' using errcode = '22004';
  end if;

  return query
  select c.id, c.document_id, d.title, c.chunk_index, ch.chapter_number, ch.title,
         c.topic_id, t.topic_number, t.title, c.heading, c.page_start, c.page_end, c.content
  from academic.content_chunks c
  join academic.content_documents d on d.id = c.document_id and d.current_version_id = c.version_id
  join academic.chapters ch on ch.id = c.chapter_id
  left join academic.topics t on t.id = c.topic_id
  where c.grade_id = p_grade_id
    and c.board_code = p_board_code
    and c.chapter_id = p_chapter_id
    and (p_topic_id is null or c.topic_id = p_topic_id)
    and d.status = 'ready'
    and d.archived_at is null
  order by d.document_type, d.created_at, c.chunk_index;
end;
$$;

-- -----------------------------------------------------------------------------
-- Access
-- -----------------------------------------------------------------------------
alter table academic.boards enable row level security;
alter table academic.content_versions enable row level security;
alter table academic.ingestion_logs enable row level security;

create policy "Signed-in users can read boards" on academic.boards
  for select to authenticated using (true);

drop policy "Signed-in users can read ready content" on academic.content_documents;
create policy "Signed-in users can read published documents" on academic.content_documents
  for select to authenticated using (
    (status = 'ready' and current_version_id is not null and archived_at is null)
    or private.is_platform_admin()
  );

drop policy "Signed-in users can read content chunks" on academic.content_chunks;
create policy "Signed-in users can read current content chunks" on academic.content_chunks
  for select to authenticated using (
    exists (
      select 1 from academic.content_documents d
      where d.id = document_id and d.current_version_id = version_id
        and d.status = 'ready' and d.archived_at is null
    )
    or private.is_platform_admin()
  );

create policy "Admins can read content versions" on academic.content_versions
  for select to authenticated using (private.is_platform_admin());
create policy "Admins can read ingestion logs" on academic.ingestion_logs
  for select to authenticated using (private.is_platform_admin());

revoke all on academic.boards, academic.content_versions, academic.ingestion_logs from anon, authenticated;
grant select on academic.boards, academic.content_versions, academic.ingestion_logs to authenticated;
grant all on academic.boards, academic.content_versions, academic.ingestion_logs to service_role;
grant usage on all sequences in schema academic to service_role;

revoke execute on function
  academic.register_content_version, academic.start_content_version, academic.set_content_version_stage,
  academic.ensure_content_outline, academic.complete_content_version, academic.fail_content_version,
  academic.set_current_content_version
from public, anon, authenticated;
grant execute on function
  academic.register_content_version, academic.start_content_version, academic.set_content_version_stage,
  academic.ensure_content_outline, academic.complete_content_version, academic.fail_content_version,
  academic.set_current_content_version
to service_role;

revoke execute on function academic.search_content, academic.get_chapter_content from public, anon;
grant execute on function academic.search_content, academic.get_chapter_content to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Storage: originals are private to administrators
-- -----------------------------------------------------------------------------
update storage.buckets
set allowed_mime_types = array[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain', 'text/markdown',
  'image/png', 'image/jpeg', 'image/webp'
]
where id = 'academic-content';

drop policy "Signed-in users read academic content files" on storage.objects;
create policy "Admins read academic content files" on storage.objects
  for select to authenticated
  using (bucket_id = 'academic-content' and private.is_platform_admin());
-- Uploads use signed upload URLs issued by the server after an admin check;
-- no direct insert/update/delete policy exists for this bucket.

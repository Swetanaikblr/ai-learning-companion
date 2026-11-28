-- =============================================================================
-- 0200 Academic content repository (schema `academic`)
--
-- Shared CBSE curriculum: grades, subjects, chapters, topics and official
-- content documents with embeddings. Contains NO family or child data.
-- Signed-in users can read it; only trusted server code (service role) writes.
-- =============================================================================

create table academic.grades (
  id smallint primary key check (id between 1 and 12),
  name text not null,
  board text not null default 'CBSE',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table academic.subjects (
  id uuid primary key default gen_random_uuid(),
  grade_id smallint not null references academic.grades (id) on delete restrict,
  code text not null,
  name text not null,
  description text,
  display_order smallint not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (grade_id, code)
);

create table academic.chapters (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references academic.subjects (id) on delete cascade,
  chapter_number smallint not null check (chapter_number > 0),
  title text not null,
  summary text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (subject_id, chapter_number)
);

create table academic.topics (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references academic.chapters (id) on delete cascade,
  topic_number smallint not null check (topic_number > 0),
  title text not null,
  summary text,
  learning_objectives text[] not null default '{}',
  estimated_minutes smallint check (estimated_minutes > 0),
  difficulty smallint check (difficulty between 1 and 5),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (chapter_id, topic_number)
);

create index subjects_grade_idx on academic.subjects (grade_id);
create index chapters_subject_idx on academic.chapters (subject_id);
create index topics_chapter_idx on academic.topics (chapter_id);

-- Official / curated study material (e.g. textbook PDFs) and its embeddings.
create table academic.content_documents (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid references academic.subjects (id) on delete set null,
  chapter_id uuid references academic.chapters (id) on delete set null,
  topic_id uuid references academic.topics (id) on delete set null,
  title text not null,
  document_type public.document_type not null default 'reference',
  storage_path text,
  mime_type text,
  language text not null default 'en',
  source text,
  license text,
  status public.processing_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table academic.content_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references academic.content_documents (id) on delete cascade,
  topic_id uuid references academic.topics (id) on delete set null,
  chunk_index integer not null,
  content text not null,
  token_count integer,
  metadata jsonb not null default '{}'::jsonb,
  embedding extensions.vector(1024),
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);

create index content_documents_chapter_idx on academic.content_documents (chapter_id);
create index content_chunks_document_idx on academic.content_chunks (document_id);
create index content_chunks_topic_idx on academic.content_chunks (topic_id);
create index content_chunks_embedding_idx on academic.content_chunks
  using hnsw (embedding extensions.vector_cosine_ops);

create trigger set_updated_at before update on academic.subjects
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on academic.chapters
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on academic.topics
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on academic.content_documents
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Semantic search over curated content, optionally filtered to a grade/subject.
-- -----------------------------------------------------------------------------
create function academic.match_content_chunks(
  query_embedding extensions.vector(1024),
  match_count integer default 5,
  filter_grade_id smallint default null,
  filter_subject_id uuid default null,
  min_similarity double precision default 0.0
)
returns table (
  id uuid,
  document_id uuid,
  topic_id uuid,
  content text,
  metadata jsonb,
  similarity double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    c.id, c.document_id, c.topic_id, c.content, c.metadata,
    1 - (c.embedding operator(extensions.<=>) query_embedding) as similarity
  from academic.content_chunks c
  join academic.content_documents d on d.id = c.document_id
  left join academic.subjects s on s.id = d.subject_id
  where c.embedding is not null
    and d.status = 'ready'
    and (filter_subject_id is null or d.subject_id = filter_subject_id)
    and (filter_grade_id is null or s.grade_id = filter_grade_id)
    and 1 - (c.embedding operator(extensions.<=>) query_embedding) >= min_similarity
  order by c.embedding operator(extensions.<=>) query_embedding
  limit least(match_count, 50);
$$;

-- -----------------------------------------------------------------------------
-- Access: read-only for signed-in users, writes only via service role.
-- -----------------------------------------------------------------------------
alter table academic.grades enable row level security;
alter table academic.subjects enable row level security;
alter table academic.chapters enable row level security;
alter table academic.topics enable row level security;
alter table academic.content_documents enable row level security;
alter table academic.content_chunks enable row level security;

create policy "Signed-in users can read grades" on academic.grades
  for select to authenticated using (true);
create policy "Signed-in users can read subjects" on academic.subjects
  for select to authenticated using (true);
create policy "Signed-in users can read chapters" on academic.chapters
  for select to authenticated using (true);
create policy "Signed-in users can read topics" on academic.topics
  for select to authenticated using (true);
create policy "Signed-in users can read ready content" on academic.content_documents
  for select to authenticated using (status = 'ready');
create policy "Signed-in users can read content chunks" on academic.content_chunks
  for select to authenticated using (
    exists (select 1 from academic.content_documents d where d.id = document_id and d.status = 'ready')
  );

revoke all on all tables in schema academic from anon, authenticated;
grant select on all tables in schema academic to authenticated;
grant all on all tables in schema academic to service_role;
grant execute on function academic.match_content_chunks to authenticated, service_role;
revoke execute on function academic.match_content_chunks from public, anon;

-- -----------------------------------------------------------------------------
-- Master data: CBSE grades 6-10 and their core subjects (public curriculum
-- structure, not personal data). Chapters and topics are loaded separately.
-- -----------------------------------------------------------------------------
insert into academic.grades (id, name) values
  (6, 'Class 6'), (7, 'Class 7'), (8, 'Class 8'), (9, 'Class 9'), (10, 'Class 10');

insert into academic.subjects (grade_id, code, name, display_order)
select g.id, s.code, s.name, s.display_order
from academic.grades g
cross join (values
  ('ENG',  'English',        1),
  ('HIN',  'Hindi',          2),
  ('MATH', 'Mathematics',    3),
  ('SCI',  'Science',        4),
  ('SST',  'Social Science', 5)
) as s (code, name, display_order)
where g.id between 6 and 10;

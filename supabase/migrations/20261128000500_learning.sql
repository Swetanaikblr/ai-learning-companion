-- =============================================================================
-- 0500 Learning: family documents (with embeddings), study sessions,
--      topic progress and AI tutor conversation history
-- =============================================================================

-- Lets child-scoped rows also carry family_id with a guaranteed match.
alter table public.child_profiles add constraint child_profiles_id_family_key unique (id, family_id);

-- -----------------------------------------------------------------------------
-- Family academic documents: material a family uploads (notes, homework,
-- worksheets). Separate from academic.content_documents, which is shared.
-- -----------------------------------------------------------------------------
create table public.family_documents (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  child_id uuid,
  title text not null check (char_length(title) between 1 and 200),
  document_type public.document_type not null default 'notes',
  subject_id uuid references academic.subjects (id) on delete set null,
  chapter_id uuid references academic.chapters (id) on delete set null,
  topic_id uuid references academic.topics (id) on delete set null,
  storage_bucket text not null default 'family-files',
  storage_path text,
  mime_type text,
  size_bytes bigint check (size_bytes >= 0),
  page_count integer check (page_count >= 0),
  status public.processing_status not null default 'pending',
  error_message text,
  uploaded_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, family_id),
  foreign key (child_id, family_id) references public.child_profiles (id, family_id) on delete cascade
);

create index family_documents_family_idx on public.family_documents (family_id, created_at desc);
create index family_documents_child_idx on public.family_documents (child_id);

create table public.family_document_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  family_id uuid not null,
  chunk_index integer not null,
  content text not null,
  token_count integer,
  metadata jsonb not null default '{}'::jsonb,
  embedding extensions.vector(1024),
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index),
  foreign key (document_id, family_id) references public.family_documents (id, family_id) on delete cascade
);

create index family_document_chunks_family_idx on public.family_document_chunks (family_id);
create index family_document_chunks_embedding_idx on public.family_document_chunks
  using hnsw (embedding extensions.vector_cosine_ops);

-- -----------------------------------------------------------------------------
-- Study sessions and per-topic progress
-- -----------------------------------------------------------------------------
create table public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  subject_id uuid references academic.subjects (id) on delete set null,
  topic_id uuid references academic.topics (id) on delete set null,
  timetable_entry_id uuid,
  status text not null default 'planned' check (status in ('planned', 'active', 'completed', 'abandoned')),
  planned_minutes smallint check (planned_minutes between 1 and 600),
  started_at timestamptz,
  ended_at timestamptz,
  focus_minutes integer check (focus_minutes >= 0),
  break_count smallint not null default 0 check (break_count >= 0),
  self_rating smallint check (self_rating between 1 and 5),
  summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, child_id),
  constraint session_time_order check (ended_at is null or started_at is null or ended_at >= started_at),
  foreign key (timetable_entry_id, child_id)
    references public.timetable_entries (id, child_id) on delete set null (timetable_entry_id)
);

create index study_sessions_child_idx on public.study_sessions (child_id, created_at desc);

create table public.topic_progress (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  topic_id uuid not null references academic.topics (id) on delete cascade,
  status text not null default 'not_started'
    check (status in ('not_started', 'learning', 'practising', 'needs_review', 'mastered')),
  mastery_score numeric(5, 2) not null default 0 check (mastery_score between 0 and 100),
  time_spent_minutes integer not null default 0 check (time_spent_minutes >= 0),
  sessions_count integer not null default 0 check (sessions_count >= 0),
  last_studied_at timestamptz,
  next_review_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (child_id, topic_id)
);

create index topic_progress_review_idx on public.topic_progress (child_id, next_review_at);

-- -----------------------------------------------------------------------------
-- Conversation history with the AI tutor
-- -----------------------------------------------------------------------------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.child_profiles (id) on delete cascade,
  study_session_id uuid,
  title text,
  mode text not null default 'tutor'
    check (mode in ('tutor', 'homework_help', 'revision', 'quiz_review', 'free_chat')),
  subject_id uuid references academic.subjects (id) on delete set null,
  topic_id uuid references academic.topics (id) on delete set null,
  last_message_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, child_id),
  foreign key (study_session_id, child_id)
    references public.study_sessions (id, child_id) on delete set null (study_session_id)
);

create index conversations_child_idx on public.conversations (child_id, last_message_at desc nulls last);

create table public.conversation_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  child_id uuid not null,
  role text not null check (role in ('user', 'assistant', 'system', 'tool')),
  content text not null default '',
  -- full API content blocks (tool use, citations) when plain text is not enough
  content_blocks jsonb,
  model text,
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  stop_reason text,
  created_at timestamptz not null default now(),
  foreign key (conversation_id, child_id)
    references public.conversations (id, child_id) on delete cascade
);

create index conversation_messages_conversation_idx on public.conversation_messages (conversation_id, created_at);

create function private.touch_conversation()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.conversations set last_message_at = new.created_at where id = new.conversation_id;
  return new;
end;
$$;

create trigger touch_conversation after insert on public.conversation_messages
  for each row execute function private.touch_conversation();

create trigger set_updated_at before update on public.family_documents
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.study_sessions
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.topic_progress
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.conversations
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Semantic search over a family's own documents (RLS applies: security invoker)
-- -----------------------------------------------------------------------------
create function public.match_family_document_chunks(
  query_embedding extensions.vector(1024),
  match_count integer default 5,
  filter_child_id uuid default null,
  filter_subject_id uuid default null,
  min_similarity double precision default 0.0
)
returns table (
  id uuid,
  document_id uuid,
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
    c.id, c.document_id, c.content, c.metadata,
    1 - (c.embedding operator(extensions.<=>) query_embedding) as similarity
  from public.family_document_chunks c
  join public.family_documents d on d.id = c.document_id
  where c.embedding is not null
    and d.status = 'ready'
    and (filter_child_id is null or d.child_id = filter_child_id)
    and (filter_subject_id is null or d.subject_id = filter_subject_id)
    and 1 - (c.embedding operator(extensions.<=>) query_embedding) >= min_similarity
  order by c.embedding operator(extensions.<=>) query_embedding
  limit least(match_count, 50);
$$;

revoke execute on function public.match_family_document_chunks from public, anon;
grant execute on function public.match_family_document_chunks to authenticated, service_role;

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.family_documents enable row level security;
alter table public.family_document_chunks enable row level security;
alter table public.study_sessions enable row level security;
alter table public.topic_progress enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_messages enable row level security;

-- family documents: parents see all family documents; a child sees their own
create policy "Parents and the owning child read documents" on public.family_documents
  for select to authenticated
  using (private.is_family_parent(family_id) or (child_id is not null and private.is_child_self(child_id)));
create policy "Parents and the child upload documents" on public.family_documents
  for insert to authenticated
  with check (private.is_family_parent(family_id) or (child_id is not null and private.is_child_self(child_id)));
create policy "Parents update documents" on public.family_documents
  for update to authenticated
  using (private.is_family_parent(family_id)) with check (private.is_family_parent(family_id));
create policy "Parents delete documents" on public.family_documents
  for delete to authenticated using (private.is_family_parent(family_id));

-- chunks are written by the server ingestion pipeline; users can only read
create policy "Readers of a document read its chunks" on public.family_document_chunks
  for select to authenticated
  using (
    private.is_family_parent(family_id)
    or exists (
      select 1 from public.family_documents d
      where d.id = document_id and d.child_id is not null and private.is_child_self(d.child_id)
    )
  );

-- study sessions: the child runs them, parents can also manage
create policy "Parents and the child read sessions" on public.study_sessions
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents and the child create sessions" on public.study_sessions
  for insert to authenticated with check (private.can_access_child(child_id));
create policy "Parents and the child update sessions" on public.study_sessions
  for update to authenticated
  using (private.can_access_child(child_id)) with check (private.can_access_child(child_id));
create policy "Parents delete sessions" on public.study_sessions
  for delete to authenticated using (private.is_parent_of_child(child_id));

-- topic progress: computed by the server; parents may adjust; child reads
create policy "Parents and the child read progress" on public.topic_progress
  for select to authenticated using (private.can_access_child(child_id));
create policy "Parents add progress" on public.topic_progress
  for insert to authenticated with check (private.is_parent_of_child(child_id));
create policy "Parents update progress" on public.topic_progress
  for update to authenticated
  using (private.is_parent_of_child(child_id)) with check (private.is_parent_of_child(child_id));
create policy "Parents delete progress" on public.topic_progress
  for delete to authenticated using (private.is_parent_of_child(child_id));

-- conversations
create policy "Parents and the child read conversations" on public.conversations
  for select to authenticated using (private.can_access_child(child_id));
create policy "The child starts conversations" on public.conversations
  for insert to authenticated with check (private.can_access_child(child_id));
create policy "Parents and the child update conversations" on public.conversations
  for update to authenticated
  using (private.can_access_child(child_id)) with check (private.can_access_child(child_id));
create policy "Parents delete conversations" on public.conversations
  for delete to authenticated using (private.is_parent_of_child(child_id));

-- messages: the child writes their own 'user' turns; assistant replies are
-- stored by the server (service role) so they cannot be forged by clients
create policy "Parents and the child read messages" on public.conversation_messages
  for select to authenticated using (private.can_access_child(child_id));
create policy "The child adds their own messages" on public.conversation_messages
  for insert to authenticated with check (private.is_child_self(child_id) and role = 'user');
create policy "Parents delete messages" on public.conversation_messages
  for delete to authenticated using (private.is_parent_of_child(child_id));

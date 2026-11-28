-- =============================================================================
-- 1200 Videos and extra teaching material
--
-- Explanation videos join the shared repository as documents of type 'video':
-- the admin uploads the video's transcript or subtitle file (.vtt/.srt/.txt),
-- which is indexed like any other text, and records the video's link. Chunks
-- from subtitle files keep the second they start at (metadata.start_seconds),
-- so the tutor can link to the exact moment in the video.
-- =============================================================================

alter type public.document_type add value if not exists 'video';

alter table academic.content_documents
  add column media_url text
    constraint content_documents_media_url_check check (media_url is null or (media_url ~ '^https://' and char_length(media_url) <= 500));

-- Subtitle files are accepted as originals.
update storage.buckets
set allowed_mime_types = array[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain', 'text/markdown', 'text/vtt', 'application/x-subrip',
  'image/png', 'image/jpeg', 'image/webp'
]
where id = 'academic-content';

-- Search results also say what kind of material each match is and, for videos,
-- where to watch it. (The return type changes, so the function is recreated.)
drop function academic.search_content(smallint, extensions.vector, text, text, uuid, uuid, uuid, integer, double precision);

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
  document_type text,
  media_url text,
  start_seconds integer,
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
         c.heading, c.page_start, c.page_end, c.content,
         d.document_type::text, d.media_url, nullif(c.metadata ->> 'start_seconds', '')::integer,
         f.sim, f.kr, f.score::double precision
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

revoke execute on function academic.search_content from public, anon;
grant execute on function academic.search_content to authenticated, service_role;

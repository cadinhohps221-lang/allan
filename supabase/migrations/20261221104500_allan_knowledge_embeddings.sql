-- Semantic knowledge search with Cloudflare Workers AI bge-m3 (1024 dims).
-- The knowledge base intentionally starts empty: Cadinho will upload the
-- Agilizar sources later. No dynamic bank rule is seeded here.

alter table public.knowledge_entries
  alter column embedding type vector(1024);

create index if not exists idx_knowledge_entries_embedding_hnsw
  on public.knowledge_entries using hnsw (embedding vector_cosine_ops)
  where embedding is not null;

create or replace function public.match_knowledge(
  query_embedding vector(1024),
  match_count integer default 8
)
returns table (
  id uuid,
  bank text,
  product text,
  topic text,
  subject text,
  title text,
  question text,
  content text,
  valid_from date,
  valid_until date,
  source_id uuid,
  source_name text,
  source_type text,
  source_url text,
  source_precedence integer,
  approved_by uuid,
  approved_at timestamptz,
  similarity double precision
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    e.id, e.bank, e.product, e.topic, e.subject, e.title, e.question,
    e.content, e.valid_from, e.valid_until, e.source_id, e.source_name,
    e.source_type, e.source_url, e.source_precedence, e.approved_by,
    e.approved_at,
    1 - (e.embedding <=> query_embedding) as similarity
  from public.knowledge_entries e
  where e.status = 'active'
    and e.approved_at is not null
    and e.embedding is not null
    and (e.valid_from is null or e.valid_from <= current_date)
    and (e.valid_until is null or e.valid_until >= current_date)
  order by e.embedding <=> query_embedding, e.source_precedence asc nulls last
  limit greatest(1, least(coalesce(match_count, 8), 20));
$$;

revoke all on function public.match_knowledge(vector, integer) from public;
grant execute on function public.match_knowledge(vector, integer) to authenticated;

comment on column public.knowledge_entries.embedding is
  'Workers AI bge-m3 embedding (1024 dimensions), generated when an approved knowledge entry is saved.';
comment on function public.match_knowledge(vector, integer) is
  'Returns only active, approved, currently valid knowledge entries; RLS of the calling operator applies.';

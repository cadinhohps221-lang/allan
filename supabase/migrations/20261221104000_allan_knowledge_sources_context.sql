-- Knowledge entries carry bank/product/subject/source/validity/approver.
-- Embeddings are prepared for later semantic search; structured text search
-- remains the active path until an embedding provider is configured.

create extension if not exists vector;

alter table public.knowledge_entries
  add column if not exists product text,
  add column if not exists subject text,
  add column if not exists source_name text,
  add column if not exists source_type text,
  add column if not exists source_url text,
  add column if not exists source_precedence integer,
  add column if not exists approved_by uuid references public.operators(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists anonymized boolean not null default false,
  add column if not exists embedding vector(1536);

create index if not exists idx_knowledge_entries_bank_product_subject
  on public.knowledge_entries(bank, product, subject, status);
-- IVFFlat needs rows/maintenance to be useful; create only the column now and
-- add the vector index when embeddings are populated by a configured provider.

comment on column public.knowledge_entries.embedding is
  'Prepared for pgvector semantic search; null until an embedding provider is configured.';
comment on column public.knowledge_entries.approved_by is
  'Operator/Cadinho approval for reusable learning; real-case learning must be anonymized before approval.';

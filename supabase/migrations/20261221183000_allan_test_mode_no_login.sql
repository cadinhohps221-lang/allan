-- Allan test mode without Supabase Auth/login (Cadinho, 2026-12-21).
--
-- The browser never receives a Supabase key or the application secret. The
-- Cloudflare Worker sends x-allan-app-secret server-to-server; only its
-- SHA-256 hash is stored here, in a private schema with no anon/authenticated
-- grants. RLS policies for the anon role require that header, so the
-- publishable key alone cannot read clients/documents/knowledge.
--
-- This is still an OPEN TEST at the application URL: anyone who can open the
-- Worker can use it as administrator. Restore real authentication before any
-- real client/document use. The hash row is inserted operationally after this
-- migration; no secret or hash is committed to the repository.

create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;

create table if not exists app_private.app_secret_hashes (
  id text primary key,
  sha256_hex text not null check (sha256_hex ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table app_private.app_secret_hashes enable row level security;
revoke all on table app_private.app_secret_hashes from public, anon, authenticated;

create or replace function public.allan_app_secret_ok()
returns boolean
language sql
stable
security definer
set search_path = app_private, public
as $$
  select exists (
    select 1
      from app_private.app_secret_hashes h
     where h.id = 'allan-worker'
       and h.sha256_hex = encode(
         sha256(convert_to(
           coalesce(
             nullif(current_setting('request.headers', true), '')::jsonb
               ->> 'x-allan-app-secret', ''),
           'UTF8')),
         'hex')
  );
$$;
revoke all on function public.allan_app_secret_ok() from public;
grant execute on function public.allan_app_secret_ok() to anon, authenticated;

-- PostgREST needs table privileges in addition to RLS policies.
grant select, insert, update, delete on table
  public.operators,
  public.clients,
  public.participants,
  public.messages,
  public.document_requirements,
  public.pendencies,
  public.documents,
  public.processes,
  public.history,
  public.pending_client_creations,
  public.knowledge_sources,
  public.knowledge_entries,
  public.general_messages
to anon;

-- One secret-gated policy per application table. Existing authenticated
-- policies are preserved for a future return to real login.
do $$
declare
  t text;
begin
  foreach t in array array[
    'operators','clients','participants','messages','document_requirements',
    'pendencies','documents','processes','history','pending_client_creations',
    'knowledge_sources','knowledge_entries','general_messages'
  ] loop
    execute format('drop policy if exists allan_test_worker_all on public.%I', t);
    execute format(
      'create policy allan_test_worker_all on public.%I for all to anon '
      'using (public.allan_app_secret_ok()) '
      'with check (public.allan_app_secret_ok())', t);
  end loop;
end $$;

grant execute on function public.client_exists(uuid) to anon;
grant execute on function public.match_knowledge(vector, integer) to anon;

-- Private original documents: same Worker-secret gate, bucket-bound and
-- client-folder-bound. No public bucket and no anon-open storage policy.
drop policy if exists allan_test_storage_select on storage.objects;
create policy allan_test_storage_select on storage.objects for select to anon
using (
  bucket_id = 'client-documents'
  and public.allan_app_secret_ok()
  and public.client_exists(nullif(split_part(name, '/', 1), '')::uuid)
);
drop policy if exists allan_test_storage_insert on storage.objects;
create policy allan_test_storage_insert on storage.objects for insert to anon
with check (
  bucket_id = 'client-documents'
  and public.allan_app_secret_ok()
  and public.client_exists(nullif(split_part(name, '/', 1), '')::uuid)
);
drop policy if exists allan_test_storage_update on storage.objects;
create policy allan_test_storage_update on storage.objects for update to anon
using (
  bucket_id = 'client-documents'
  and public.allan_app_secret_ok()
  and public.client_exists(nullif(split_part(name, '/', 1), '')::uuid)
)
with check (
  bucket_id = 'client-documents'
  and public.allan_app_secret_ok()
  and public.client_exists(nullif(split_part(name, '/', 1), '')::uuid)
);
drop policy if exists allan_test_storage_delete on storage.objects;
create policy allan_test_storage_delete on storage.objects for delete to anon
using (
  bucket_id = 'client-documents'
  and public.allan_app_secret_ok()
  and public.client_exists(nullif(split_part(name, '/', 1), '')::uuid)
);

comment on function public.allan_app_secret_ok() is
  'Allan open-test gate: true only when the Worker sends x-allan-app-secret matching the private SHA-256 hash. Not user authentication.';

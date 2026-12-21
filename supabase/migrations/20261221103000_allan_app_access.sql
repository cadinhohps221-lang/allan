-- App access hardening: first-admin bootstrap, pendency idempotency,
-- audit inserts for copy/download, and storage paths bound to a client folder.

create unique index if not exists idx_pendencies_client_code_open
  on public.pendencies(client_id, code)
  where status = 'aberta' and code is not null;

create or replace function public.client_exists(client_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.clients c
    where c.id = client_uuid and c.deleted_at is null
  );
$$;

create or replace function public.claim_first_admin()
returns public.operators
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.operators;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  -- Serialize bootstrap attempts. This only works while no active admin exists;
  -- after Cadinho claims admin, every later operator must be activated by an admin.
  perform pg_advisory_xact_lock(hashtext('allan_first_admin'));

  if exists (select 1 from public.operators where role = 'admin' and active) then
    raise exception 'admin already exists';
  end if;

  update public.operators
     set role = 'admin',
         active = true,
         permissions = '["clients.view","clients.create","clients.edit","clients.delete","documents.upload","documents.download","documents.delete","copy.ficha","copy.whatsapp","operators.manage"]'::jsonb,
         deactivated_at = null,
         deactivated_by = null
   where id = auth.uid()
   returning * into result;

  if result.id is null then
    raise exception 'operator profile not found';
  end if;

  insert into public.history(operator_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'operator.claimed_first_admin', 'operator', auth.uid(), '{}'::jsonb);

  return result;
end;
$$;

revoke all on function public.claim_first_admin() from public;
grant execute on function public.claim_first_admin() to authenticated;
revoke all on function public.client_exists(uuid) from public;
grant execute on function public.client_exists(uuid) to authenticated;

drop policy if exists history_insert on public.history;
create policy history_insert on public.history for insert to authenticated
with check (
  public.has_permission('clients.view')
  or public.has_permission('clients.edit')
  or public.has_permission('clients.create')
  or public.has_permission('documents.upload')
  or public.has_permission('documents.download')
  or public.has_permission('operators.manage')
);

drop policy if exists client_documents_storage_select on storage.objects;
create policy client_documents_storage_select on storage.objects for select to authenticated
using (
  bucket_id = 'client-documents'
  and public.has_permission('documents.download')
  and public.client_exists(nullif(split_part(name, '/', 1), '')::uuid)
);
drop policy if exists client_documents_storage_insert on storage.objects;
create policy client_documents_storage_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'client-documents'
  and public.has_permission('documents.upload')
  and public.client_exists(nullif(split_part(name, '/', 1), '')::uuid)
);
drop policy if exists client_documents_storage_update on storage.objects;
create policy client_documents_storage_update on storage.objects for update to authenticated
using (
  bucket_id = 'client-documents'
  and public.has_permission('documents.upload')
  and public.client_exists(nullif(split_part(name, '/', 1), '')::uuid)
)
with check (
  bucket_id = 'client-documents'
  and public.has_permission('documents.upload')
  and public.client_exists(nullif(split_part(name, '/', 1), '')::uuid)
);
drop policy if exists client_documents_storage_delete on storage.objects;
create policy client_documents_storage_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'client-documents'
  and public.has_permission('documents.delete')
  and public.client_exists(nullif(split_part(name, '/', 1), '')::uuid)
);

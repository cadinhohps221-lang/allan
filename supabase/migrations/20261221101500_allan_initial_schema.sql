-- Analista de Processos / Projeto Allan
-- Initial Supabase schema. Documents always belong to a client.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

create table if not exists public.operators (
  id uuid primary key references auth.users(id) on delete restrict,
  name text not null default '',
  email text not null unique,
  role text not null default 'analista' check (role in ('admin','analista','consulta')),
  permissions jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deactivated_at timestamptz,
  deactivated_by uuid references public.operators(id) on delete set null
);

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  legacy_id bigint unique,
  name text not null default '',
  cpf text,
  birth_date date,
  phone text,
  email text,
  origin text,
  broker text,
  quinto_andar boolean,
  marital_status text,
  income_composition text,
  income numeric(14,2),
  income_type text,
  property_city text,
  property_value numeric(14,2),
  down_payment numeric(14,2),
  fgts_balance numeric(14,2),
  term_months integer,
  bank text,
  phase text not null default 'triagem',
  progress integer not null default 0 check (progress between 0 and 100),
  triage_data jsonb not null default '{}'::jsonb,
  created_by uuid references public.operators(id) on delete set null,
  updated_by uuid references public.operators(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.operators(id) on delete set null
);

create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  participant_type text not null check (participant_type in ('primeiro_proponente','conjuge','segundo_proponente','vendedor','corretor','outro')),
  name text not null default '',
  cpf text,
  birth_date date,
  phone text,
  email text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  legacy_id bigint unique,
  client_id uuid not null references public.clients(id) on delete restrict,
  operator_id uuid references public.operators(id) on delete set null,
  role text not null check (role in ('user','assistant','system','client','operator')),
  operator_name text not null default '',
  channel text not null default 'chat' check (channel in ('chat','whatsapp','instagram','email','manual')),
  text text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.document_requirements (
  code text primary key,
  title text not null,
  sort_order integer not null default 0,
  active boolean not null default true
);

create table if not exists public.pendencies (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  code text,
  title text not null,
  status text not null default 'aberta' check (status in ('aberta','resolvida','cancelada')),
  opened_by uuid references public.operators(id) on delete set null,
  opened_at timestamptz not null default now(),
  resolved_by uuid references public.operators(id) on delete set null,
  resolved_at timestamptz,
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  legacy_id bigint unique,
  client_id uuid not null references public.clients(id) on delete restrict,
  participant_id uuid references public.participants(id) on delete set null,
  message_id uuid references public.messages(id) on delete set null,
  requirement_code text references public.document_requirements(code) on delete set null,
  resolved_pendency_id uuid references public.pendencies(id) on delete set null,
  doc_type text not null default 'nao_classificado',
  classification text not null default '',
  status text not null default 'recebido' check (status in ('recebido','conferido','pendente','rejeitado','substituido','excluido')),
  storage_bucket text not null default 'client-documents',
  storage_path text,
  original_name text not null,
  organized_name text,
  mime_type text not null default '',
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  sha256 text,
  extracted_text text not null default '',
  uploaded_by uuid references public.operators(id) on delete set null,
  uploaded_by_name text not null default '',
  uploaded_at timestamptz not null default now(),
  checked_by uuid references public.operators(id) on delete set null,
  checked_at timestamptz,
  version integer not null default 1 check (version > 0),
  replaces_document_id uuid references public.documents(id) on delete set null,
  duplicate_of_document_id uuid references public.documents(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.operators(id) on delete set null,
  constraint documents_storage_path_required_for_original check (storage_path is not null or status = 'pendente')
);

create table if not exists public.processes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  bank text,
  product text,
  phase text not null default 'triagem',
  proposal_number text,
  status text not null default 'ativo',
  data jsonb not null default '{}'::jsonb,
  created_by uuid references public.operators(id) on delete set null,
  updated_by uuid references public.operators(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.history (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients(id) on delete restrict,
  operator_id uuid references public.operators(id) on delete set null,
  action text not null,
  entity_type text not null default '',
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.pending_client_creations (
  session_key text primary key,
  operator_id uuid references public.operators(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 minutes')
);

insert into public.document_requirements(code,title,sort_order) values
  ('identificacao_cpf','Documento de identificação e CPF',1),
  ('comprovante_residencia','Comprovante de residência',2),
  ('certidao_estado_civil','Certidão de estado civil e dados do cônjuge',3),
  ('comprovantes_renda','Comprovantes de renda',4),
  ('ctps_fgts','CTPS digital e extrato do FGTS',5),
  ('imovel_matricula_vendedor','Dados do imóvel, matrícula e vendedor',6),
  ('origem_confirmada','Corretor/origem completa confirmada',7)
on conflict (code) do update set title=excluded.title, sort_order=excluded.sort_order, active=true;

create index if not exists idx_clients_name_trgm on public.clients using gin (name gin_trgm_ops);
create index if not exists idx_clients_cpf on public.clients(cpf) where cpf is not null;
create index if not exists idx_clients_phone on public.clients(phone) where phone is not null;
create index if not exists idx_clients_email on public.clients(lower(email)) where email is not null;
create index if not exists idx_clients_updated on public.clients(updated_at desc) where deleted_at is null;
create index if not exists idx_participants_client on public.participants(client_id);
create index if not exists idx_messages_client_created on public.messages(client_id,created_at,id);
create index if not exists idx_pendencies_client_status on public.pendencies(client_id,status);
create index if not exists idx_documents_client_uploaded on public.documents(client_id,uploaded_at desc) where deleted_at is null;
create index if not exists idx_documents_client_sha on public.documents(client_id,sha256) where sha256 is not null and deleted_at is null;
create index if not exists idx_documents_requirement on public.documents(client_id,requirement_code,status);
create index if not exists idx_processes_client on public.processes(client_id,updated_at desc);
create index if not exists idx_history_client_created on public.history(client_id,created_at desc);
create index if not exists idx_history_operator_created on public.history(operator_id,created_at desc);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_operators_updated on public.operators;
create trigger trg_operators_updated before update on public.operators for each row execute function public.set_updated_at();
drop trigger if exists trg_clients_updated on public.clients;
create trigger trg_clients_updated before update on public.clients for each row execute function public.set_updated_at();
drop trigger if exists trg_participants_updated on public.participants;
create trigger trg_participants_updated before update on public.participants for each row execute function public.set_updated_at();
drop trigger if exists trg_pendencies_updated on public.pendencies;
create trigger trg_pendencies_updated before update on public.pendencies for each row execute function public.set_updated_at();
drop trigger if exists trg_documents_updated on public.documents;
create trigger trg_documents_updated before update on public.documents for each row execute function public.set_updated_at();
drop trigger if exists trg_processes_updated on public.processes;
create trigger trg_processes_updated before update on public.processes for each row execute function public.set_updated_at();

create or replace function public.has_permission(permission_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.operators o
    where o.id = auth.uid()
      and o.active
      and (o.role = 'admin' or o.permissions ? permission_key)
  );
$$;

create or replace function public.handle_new_operator()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.operators(id,name,email,role,permissions,active)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'name',''),
    coalesce(new.email,''),
    'consulta',
    '["clients.view"]'::jsonb,
    false
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_operator on auth.users;
create trigger on_auth_user_created_operator
after insert on auth.users
for each row execute function public.handle_new_operator();

alter table public.operators enable row level security;
alter table public.clients enable row level security;
alter table public.participants enable row level security;
alter table public.messages enable row level security;
alter table public.document_requirements enable row level security;
alter table public.pendencies enable row level security;
alter table public.documents enable row level security;
alter table public.processes enable row level security;
alter table public.history enable row level security;
alter table public.pending_client_creations enable row level security;

drop policy if exists operators_select on public.operators;
create policy operators_select on public.operators for select to authenticated
using (id = auth.uid() or public.has_permission('operators.manage'));
drop policy if exists operators_insert on public.operators;
create policy operators_insert on public.operators for insert to authenticated
with check (public.has_permission('operators.manage'));
drop policy if exists operators_update on public.operators;
create policy operators_update on public.operators for update to authenticated
using (public.has_permission('operators.manage'))
with check (public.has_permission('operators.manage'));

drop policy if exists clients_select on public.clients;
create policy clients_select on public.clients for select to authenticated
using (public.has_permission('clients.view'));
drop policy if exists clients_insert on public.clients;
create policy clients_insert on public.clients for insert to authenticated
with check (public.has_permission('clients.create'));
drop policy if exists clients_update on public.clients;
create policy clients_update on public.clients for update to authenticated
using (public.has_permission('clients.edit') or public.has_permission('clients.delete'))
with check (public.has_permission('clients.edit') or public.has_permission('clients.delete'));
drop policy if exists clients_delete on public.clients;
create policy clients_delete on public.clients for delete to authenticated
using (public.has_permission('clients.delete'));

drop policy if exists participants_select on public.participants;
create policy participants_select on public.participants for select to authenticated
using (public.has_permission('clients.view'));
drop policy if exists participants_write on public.participants;
create policy participants_write on public.participants for all to authenticated
using (public.has_permission('clients.edit'))
with check (public.has_permission('clients.edit') or public.has_permission('clients.create'));

drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select to authenticated
using (public.has_permission('clients.view'));
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
with check (public.has_permission('clients.edit') or public.has_permission('clients.create'));

drop policy if exists document_requirements_select on public.document_requirements;
create policy document_requirements_select on public.document_requirements for select to authenticated
using (public.has_permission('clients.view'));

drop policy if exists pendencies_select on public.pendencies;
create policy pendencies_select on public.pendencies for select to authenticated
using (public.has_permission('clients.view'));
drop policy if exists pendencies_write on public.pendencies;
create policy pendencies_write on public.pendencies for all to authenticated
using (public.has_permission('clients.edit'))
with check (public.has_permission('clients.edit') or public.has_permission('clients.create'));

drop policy if exists documents_select on public.documents;
create policy documents_select on public.documents for select to authenticated
using (public.has_permission('clients.view'));
drop policy if exists documents_insert on public.documents;
create policy documents_insert on public.documents for insert to authenticated
with check (public.has_permission('documents.upload'));
drop policy if exists documents_update on public.documents;
create policy documents_update on public.documents for update to authenticated
using (public.has_permission('documents.upload') or public.has_permission('documents.delete'))
with check (public.has_permission('documents.upload') or public.has_permission('documents.delete'));
drop policy if exists documents_delete on public.documents;
create policy documents_delete on public.documents for delete to authenticated
using (public.has_permission('documents.delete'));

drop policy if exists processes_select on public.processes;
create policy processes_select on public.processes for select to authenticated
using (public.has_permission('clients.view'));
drop policy if exists processes_write on public.processes;
create policy processes_write on public.processes for all to authenticated
using (public.has_permission('clients.edit'))
with check (public.has_permission('clients.edit') or public.has_permission('clients.create'));

drop policy if exists history_select on public.history;
create policy history_select on public.history for select to authenticated
using (public.has_permission('clients.view') or public.has_permission('operators.manage'));
drop policy if exists history_insert on public.history;
create policy history_insert on public.history for insert to authenticated
with check (public.has_permission('clients.edit') or public.has_permission('clients.create') or public.has_permission('documents.upload'));

drop policy if exists pending_creations_own on public.pending_client_creations;
create policy pending_creations_own on public.pending_client_creations for all to authenticated
using (operator_id = auth.uid() or public.has_permission('operators.manage'))
with check (operator_id = auth.uid() or public.has_permission('operators.manage'));

insert into storage.buckets(id,name,public)
values ('client-documents','client-documents',false)
on conflict (id) do update set public=false;

drop policy if exists client_documents_storage_select on storage.objects;
create policy client_documents_storage_select on storage.objects for select to authenticated
using (bucket_id='client-documents' and public.has_permission('documents.download'));
drop policy if exists client_documents_storage_insert on storage.objects;
create policy client_documents_storage_insert on storage.objects for insert to authenticated
with check (bucket_id='client-documents' and public.has_permission('documents.upload'));
drop policy if exists client_documents_storage_update on storage.objects;
create policy client_documents_storage_update on storage.objects for update to authenticated
using (bucket_id='client-documents' and public.has_permission('documents.upload'))
with check (bucket_id='client-documents' and public.has_permission('documents.upload'));
drop policy if exists client_documents_storage_delete on storage.objects;
create policy client_documents_storage_delete on storage.objects for delete to authenticated
using (bucket_id='client-documents' and public.has_permission('documents.delete'));

create or replace view public.client_overview
with (security_invoker = true) as
select
  c.*,
  coalesce(p.open_pendencies,0) as open_pendencies,
  coalesce(d.document_count,0) as document_count,
  coalesce(m.message_count,0) as message_count
from public.clients c
left join (
  select client_id,count(*)::integer as open_pendencies
  from public.pendencies where status='aberta' group by client_id
) p on p.client_id=c.id
left join (
  select client_id,count(*)::integer as document_count
  from public.documents where deleted_at is null group by client_id
) d on d.client_id=c.id
left join (
  select client_id,count(*)::integer as message_count
  from public.messages group by client_id
) m on m.client_id=c.id
where c.deleted_at is null;

comment on table public.documents is 'Every original document belongs to exactly one client through client_id; access is through that client conversation/triage.';
comment on table public.operators is 'Individual operator accounts and action permissions; deactivate instead of deleting history.';

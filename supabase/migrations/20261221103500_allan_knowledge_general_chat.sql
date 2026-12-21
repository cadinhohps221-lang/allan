-- Knowledge base (financing questions and per-bank peculiarities) and a
-- general operator chat that is deliberately separate from client chats.
-- General chat rows have no client_id and must never receive client context.

create table if not exists public.knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  source_type text not null default 'manual' check (source_type in ('help_card','bank_module','normative','screen','official_return','manual','other')),
  url text,
  bank text,
  precedence integer not null default 99 check (precedence between 1 and 99),
  active boolean not null default true,
  last_checked_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references public.operators(id) on delete set null,
  updated_by uuid references public.operators(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.knowledge_entries (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.knowledge_sources(id) on delete set null,
  bank text,
  topic text not null default 'geral',
  question text not null default '',
  title text not null,
  content text not null,
  tags text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft','active','archived')),
  valid_from date,
  valid_until date,
  version integer not null default 1 check (version > 0),
  replaces_entry_id uuid references public.knowledge_entries(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references public.operators(id) on delete set null,
  updated_by uuid references public.operators(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.general_messages (
  id uuid primary key default gen_random_uuid(),
  operator_id uuid not null references public.operators(id) on delete restrict,
  role text not null check (role in ('user','assistant','system')),
  text text not null default '',
  knowledge_entry_ids uuid[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_knowledge_entries_bank_topic on public.knowledge_entries(bank,topic,status);
create index if not exists idx_knowledge_entries_title_trgm on public.knowledge_entries using gin (title gin_trgm_ops);
create index if not exists idx_knowledge_entries_content_trgm on public.knowledge_entries using gin (content gin_trgm_ops);
create index if not exists idx_general_messages_operator_created on public.general_messages(operator_id,created_at,id);

drop trigger if exists trg_knowledge_sources_updated on public.knowledge_sources;
create trigger trg_knowledge_sources_updated before update on public.knowledge_sources
for each row execute function public.set_updated_at();
drop trigger if exists trg_knowledge_entries_updated on public.knowledge_entries;
create trigger trg_knowledge_entries_updated before update on public.knowledge_entries
for each row execute function public.set_updated_at();

alter table public.knowledge_sources enable row level security;
alter table public.knowledge_entries enable row level security;
alter table public.general_messages enable row level security;

drop policy if exists knowledge_sources_select on public.knowledge_sources;
create policy knowledge_sources_select on public.knowledge_sources for select to authenticated
using (public.has_permission('knowledge.view') or public.has_permission('clients.view'));
drop policy if exists knowledge_sources_write on public.knowledge_sources;
create policy knowledge_sources_write on public.knowledge_sources for all to authenticated
using (public.has_permission('knowledge.edit'))
with check (public.has_permission('knowledge.edit'));

drop policy if exists knowledge_entries_select on public.knowledge_entries;
create policy knowledge_entries_select on public.knowledge_entries for select to authenticated
using (public.has_permission('knowledge.view') or public.has_permission('clients.view'));
drop policy if exists knowledge_entries_write on public.knowledge_entries;
create policy knowledge_entries_write on public.knowledge_entries for all to authenticated
using (public.has_permission('knowledge.edit'))
with check (public.has_permission('knowledge.edit'));

drop policy if exists general_messages_own_select on public.general_messages;
create policy general_messages_own_select on public.general_messages for select to authenticated
using (operator_id = auth.uid() and public.has_permission('general_chat.use'));
drop policy if exists general_messages_own_insert on public.general_messages;
create policy general_messages_own_insert on public.general_messages for insert to authenticated
with check (operator_id = auth.uid() and public.has_permission('general_chat.use'));

-- Extend first-admin permissions with knowledge/general-chat capabilities.
create or replace function public.claim_first_admin()
returns public.operators
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.operators;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  perform pg_advisory_xact_lock(hashtext('allan_first_admin'));
  if exists (select 1 from public.operators where role = 'admin' and active) then
    raise exception 'admin already exists';
  end if;
  update public.operators
     set role = 'admin', active = true,
         permissions = '["clients.view","clients.create","clients.edit","clients.delete","documents.upload","documents.download","documents.delete","copy.ficha","copy.whatsapp","operators.manage","knowledge.view","knowledge.edit","general_chat.use"]'::jsonb,
         deactivated_at = null, deactivated_by = null
   where id = auth.uid()
   returning * into result;
  if result.id is null then raise exception 'operator profile not found'; end if;
  insert into public.history(operator_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'operator.claimed_first_admin', 'operator', auth.uid(), '{}'::jsonb);
  return result;
end;
$$;
revoke all on function public.claim_first_admin() from public;
grant execute on function public.claim_first_admin() to authenticated;

comment on table public.knowledge_entries is 'Financing knowledge and per-bank peculiarities. Dynamic rules require an active, current source; otherwise answer not located/to confirm.';
comment on table public.general_messages is 'General operator AI chat, separate from client conversations; no client context is stored here.';

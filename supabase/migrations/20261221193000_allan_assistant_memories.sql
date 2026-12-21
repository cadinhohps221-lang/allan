-- Memória duradoura do Michelangelo (Assistente geral), separada da base de
-- fontes e da memória de cliente. Cadinho pediu em 2026-12-21: nome,
-- personalidade, preferências e decisões lembradas entre conversas, com
-- correção/esquecimento a pedido do operador. Aprendizado reutilizável de
-- regra NÃO entra aqui: continua exigindo fonte aprovada na base.

create table if not exists public.assistant_memories (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('company','operator')),
  operator_id uuid references public.operators(id) on delete set null,
  operator_name text not null default '',
  key text not null,
  content text not null,
  source text not null default 'operador',
  active boolean not null default true,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.assistant_memories enable row level security;
grant select, insert, update, delete on table public.assistant_memories to anon;
drop policy if exists allan_test_worker_all on public.assistant_memories;
create policy allan_test_worker_all on public.assistant_memories
  for all to anon
  using (public.allan_app_secret_ok())
  with check (public.allan_app_secret_ok());
create unique index if not exists assistant_memories_active_key
  on public.assistant_memories (scope, coalesce(operator_id::text,''), key)
  where active;

insert into public.assistant_memories (scope, key, content, source, created_by)
values
  ('company','nome_assistente','O nome do assistente é Michelangelo.','Cadinho em 2026-12-21','Cadinho'),
  ('company','personalidade','Michelangelo é o analista da Agilizar: acolhedor, direto, organizado, confiante, bem-humorado leve sem exagerar, linguagem natural em português, chama o operador pelo nome quando souber, comemora avanço, aponta pendência sem bronca, uma pergunta por vez, nunca robótico nem despejando texto cru.','Cadinho em 2026-12-21','Cadinho')
on conflict do nothing;

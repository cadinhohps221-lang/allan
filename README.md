# Allan — Analista de Processos (Agilizar)

Aplicação standalone do **Analista de Processos** para Cloudflare Workers, Worker **`allank`** (https://allank.cadinhohps221.workers.dev/),
mais os documentos de trabalho da Agilizar Processos Imobiliários em `agilizar/`.

## O que a aplicação faz
- Tela de chat escura e densa: **Novo chat** em branco, lista de clientes com alerta vermelho de pendências,
  abas **Conversa** e **Triagem**, operador selecionado no canto inferior esquerdo.
- Caixa rápida: Enter envia, Shift+Enter quebra linha, mensagem aparece na hora e dá para enfileirar a próxima.
- Vários arquivos de uma vez (selecionar, arrastar/soltar ou colar); PDF/texto são lidos no navegador quando há
  texto extraível, classificados por nome/conteúdo e baixam a pendência correspondente.
- Correlação sem duplicar: texto/documento de cliente existente atualiza na conversa dele; em dúvida, pede
  confirmação; sem correspondência, cria cliente novo.
- Extração determinística em pt-BR, inclusive ditado por extenso (números, e-mail com “ponto/arroba”, datas).
- Triagem editável com **salvamento automático** ao digitar/sair do campo (feedback salvando/salvo/erro),
  pendências e percentual recalculando na hora, **verde com ✓ nos 100%** (lista, percentual e Triagem),
  prévia legível em lista numerada da **ficha CRM CB** e da **mensagem de WhatsApp** com botão copiar (feedback “Copiado” e fallback manual).
- IA via binding **Workers AI** (opcional) com fallback determinístico. Não inventa dado nem regra de
  banco/FGTS/MCMV: sem fonte atual, responde “a confirmar/não localizado”.
- Banco principal **Supabase** (Postgres + Storage): clientes, mensagens, triagem,
  pendências, histórico/auditoria, operadores, documentos originais no bucket privado
  `client-documents` sempre vinculados ao cliente, base de conhecimento por banco/quesito e
  chat geral do operador separado do chat do cliente. D1 fica só como legado/backup.
- **Modo teste sem login (decisão de Cadinho em 2026-12-21):** a tela abre direto, com seletor
  local Cadinho/Allan como administrador e todas as funções liberadas. Isso **não é autenticação
  nem segurança real**: qualquer pessoa com o link pode usar como administrador. O navegador não
  recebe chave do Supabase; o Worker usa um segredo de aplicação server-side (`ALLAN_APP_SECRET`,
  secret binding) e o Supabase confere só o hash dele no RLS, para a chave publicável sozinha não
  abrir os dados. Autenticação de verdade deve voltar antes de uso real com clientes/documentos reais.
- Sem credenciais no código. WhatsApp/Instagram/e-mail ainda não conectados; nada é enviado nem lançado no CRM.

## Atualizar no Cloudflare

**Para pegar uma correção nova: só redeploy.** No dashboard, abra o Worker `allank`
conectado a este repositório (branch `main`) e clique em **Deploy**/Retry deployment,
ou rode `npm install && npx wrangler deploy`.

Pré-requisitos: bindings **D1 `DB`** (legado/backup) e **Workers AI `AI`**, variáveis
`SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` (chave **publicável**) e o **secret binding**
`ALLAN_APP_SECRET` no Worker. Nunca coloque secret/service_role nem o `ALLAN_APP_SECRET` no
código, no navegador ou neste repositório; no Supabase fica só o hash SHA-256 dele
(migration `20261221183000_allan_test_mode_no_login.sql` + inserção operacional do hash).
Confira `/api/config` (`configured:true`, `auth:"none-test"`) e `/api/health`.

Acesso de teste: abrir o link direto, sem login/senha; escolher Cadinho ou Allan no canto
inferior esquerdo só para registrar quem fez a ação.

Testes locais: `npm test`. Pacote consolidado e publicação em uma vez: `docs/ALLAN_SUPABASE_PACOTE.md`.

## Estrutura
- `wrangler.toml` — Worker `allank`, bindings D1 `DB` e Workers AI `AI`.
- `src/index.js` — API do Worker. `src/store.js` — Supabase/D1 legado. `src/logic.js` — extração/correlação/pendências. `src/ui.js` — tela.
- `supabase/migrations/` — schema, acesso, base de conhecimento e chat geral.
- `migrations/0001_init.sql` — tabelas `clients`, `messages`, `attachments`.
- `agilizar/` — desenho, instruções, perfil, simulador e exemplos fictícios.

Não contém credenciais nem lançamento real em CRM/banco.

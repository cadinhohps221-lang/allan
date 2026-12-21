# Allan — Analista de Processos (Agilizar)

Aplicação standalone do **Analista de Processos** para Cloudflare Workers, Worker **`allank`** (https://allank.cadinhohps221.workers.dev/),
mais os documentos de trabalho da Agilizar Processos Imobiliários em `agilizar/`.

## O que a aplicação faz
- Tela de chat escura e densa: **Novo chat** em branco, lista de clientes com alerta vermelho de pendências,
  abas **Conversa** e **Triagem**, operador logado no canto inferior esquerdo.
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
- Banco principal **Supabase** (Postgres + Auth + Storage): clientes, mensagens, triagem,
  pendências, histórico/auditoria, operadores/permissões, documentos originais no bucket privado
  `client-documents` sempre vinculados ao cliente, base de conhecimento por banco/quesito e
  chat geral do operador separado do chat do cliente. D1 fica só como legado/backup e modo de teste local.
- Sem credenciais no código. WhatsApp/Instagram/e-mail ainda não conectados; nada é enviado nem lançado no CRM.

## Atualizar no Cloudflare

**Para pegar uma correção nova: só redeploy.** No dashboard, abra o Worker `allank`
conectado a este repositório (branch `main`) e clique em **Deploy**/Retry deployment,
ou rode `npm install && npx wrangler deploy`.

Pré-requisitos: bindings **D1 `DB`** (legado/backup) e **Workers AI `AI`**, variável
`SUPABASE_URL` e variável `SUPABASE_PUBLISHABLE_KEY` com a chave **publicável** do projeto
Supabase `allan` (Project Settings > API Keys). Nunca coloque secret/service_role no código,
no navegador ou neste repositório. Sem a chave publicável, a tela mostra o passo de configuração
e não libera dados. Confira `/api/config` (`configured:true`) e `/api/health`.

Primeiro acesso: crie seu login na tela; o primeiro operador pode usar
“Sou o primeiro administrador” enquanto não existir admin ativo. Depois disso, novos
operadores nascem inativos e só um administrador ativa/ajusta permissões.

Testes locais: `npm test`. Pacote consolidado e publicação em uma vez: `docs/ALLAN_SUPABASE_PACOTE.md`.

## Estrutura
- `wrangler.toml` — Worker `allank`, bindings D1 `DB` e Workers AI `AI`.
- `src/index.js` — API do Worker. `src/store.js` — Supabase/D1 legado. `src/logic.js` — extração/correlação/pendências. `src/ui.js` — tela.
- `supabase/migrations/` — schema, acesso, base de conhecimento e chat geral.
- `migrations/0001_init.sql` — tabelas `clients`, `messages`, `attachments`.
- `agilizar/` — desenho, instruções, perfil, simulador e exemplos fictícios.

Não contém credenciais nem lançamento real em CRM/banco.

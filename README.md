# Allan — Analista de Processos (Agilizar)

Aplicação standalone do **Analista de Processos** para Cloudflare Workers, projeto **`allan`**,
mais os documentos de trabalho da Agilizar Processos Imobiliários em `agilizar/`.

## O que a aplicação faz
- Tela de chat escura e densa: **Novo chat** em branco, lista de clientes com alerta vermelho de pendências,
  abas **Conversa** e **Triagem**, operador genérico no canto inferior esquerdo.
- Caixa rápida: Enter envia, Shift+Enter quebra linha, mensagem aparece na hora e dá para enfileirar a próxima.
- Vários arquivos de uma vez (selecionar, arrastar/soltar ou colar); PDF/texto são lidos no navegador quando há
  texto extraível, classificados por nome/conteúdo e baixam a pendência correspondente.
- Correlação sem duplicar: texto/documento de cliente existente atualiza na conversa dele; em dúvida, pede
  confirmação; sem correspondência, cria cliente novo.
- Extração determinística em pt-BR, inclusive ditado por extenso (números, e-mail com “ponto/arroba”, datas).
- Triagem editável com pendências, progresso, copiar **ficha CRM CB** e **mensagem de WhatsApp**.
- IA via binding **Workers AI** (opcional) com fallback determinístico. Não inventa dado nem regra de
  banco/FGTS/MCMV: sem fonte atual, responde “a confirmar/não localizado”.
- Banco **D1** (`DB`) para clientes, mensagens e metadados/texto extraído dos anexos.
  Guardar o arquivo original é o próximo passo com **R2** (ainda não incluído).
- Sem credenciais no código. WhatsApp/Instagram/e-mail ainda não conectados; nada é enviado nem lançado no CRM.

## Atualizar no Cloudflare

Pré-requisitos uma única vez (dashboard ou CLI):
1. Criar o banco D1 chamado `allan`:
   `npx wrangler d1 create allan`
2. Colocar o `database_id` retornado em `wrangler.toml` (substituir `REPLACE_WITH_D1_DATABASE_ID`).
3. Aplicar as migrations:
   `npx wrangler d1 migrations apply allan --remote`
4. Confirmar os bindings do Worker `allan`: **D1** com nome `DB` e, se quiser IA, **Workers AI** com nome `AI`.

Deploy/atualização a partir deste repositório:
```bash
npm install
npx wrangler deploy
```
No dashboard da Cloudflare, conecte o Worker `allan` a este repositório GitHub (branch `main`) para
atualizar a cada push, mantendo os bindings `DB` (D1) e `AI` (Workers AI) nas configurações do Worker.
Rode as migrations D1 quando houver migration nova.

Testes locais da lógica: `npm test`.

## Estrutura
- `wrangler.toml` — Worker `allan`, bindings D1 `DB` e Workers AI `AI`.
- `src/index.js` — API do Worker. `src/logic.js` — extração/correlação/pendências. `src/ui.js` — tela.
- `migrations/0001_init.sql` — tabelas `clients`, `messages`, `attachments`.
- `agilizar/` — desenho, instruções, perfil, simulador e exemplos fictícios.

Não contém credenciais nem lançamento real em CRM/banco.

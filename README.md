# Allan — Analista de Processos (Agilizar)

Aplicação standalone do **Analista de Processos** para Cloudflare Workers, Worker **`allank`** (https://allank.cadinhohps221.workers.dev/),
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
- Triagem editável com **salvamento automático** ao digitar/sair do campo (feedback salvando/salvo/erro),
  pendências e percentual recalculando na hora, **verde com ✓ nos 100%** (lista, percentual e Triagem),
  prévia legível em lista numerada da **ficha CRM CB** e da **mensagem de WhatsApp** com botão copiar (feedback “Copiado” e fallback manual).
- IA via binding **Workers AI** (opcional) com fallback determinístico. Não inventa dado nem regra de
  banco/FGTS/MCMV: sem fonte atual, responde “a confirmar/não localizado”.
- Banco **D1** (`DB`) para clientes, mensagens e metadados/texto extraído dos anexos.
  Guardar o arquivo original é o próximo passo com **R2** (ainda não incluído).
- Sem credenciais no código. WhatsApp/Instagram/e-mail ainda não conectados; nada é enviado nem lançado no CRM.

## Atualizar no Cloudflare

**Para pegar uma correção nova: só redeploy.** No dashboard, abra o Worker `allank`
conectado a este repositório (branch `main`) e clique em **Deploy**/Retry deployment,
ou rode `npm install && npx wrangler deploy`.

Pré-requisito único: o Worker precisa do binding **D1** chamado **`DB`**
(Settings > Bindings > Add > D1 database; crie o banco se não existir).
**Não precisa rodar migration**: as tabelas são criadas automaticamente no
primeiro acesso. Workers AI com nome `AI` é opcional.
Se o binding `DB` faltar, a tela mostra erro claro com essas instruções e nada é salvo.
Confira em `/api/health` (deve responder `{"ok":true,"db":true,...}`).

Testes locais da lógica: `npm test`.

## Estrutura
- `wrangler.toml` — Worker `allank`, bindings D1 `DB` e Workers AI `AI`.
- `src/index.js` — API do Worker. `src/logic.js` — extração/correlação/pendências. `src/ui.js` — tela.
- `migrations/0001_init.sql` — tabelas `clients`, `messages`, `attachments`.
- `agilizar/` — desenho, instruções, perfil, simulador e exemplos fictícios.

Não contém credenciais nem lançamento real em CRM/banco.

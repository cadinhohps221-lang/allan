# Allan — pacote único Supabase

Entrega consolidada para publicar de uma vez, sem deploy intermediário.

## O que entra junto
1. Tela tipo chat (experiência familiar, sem marca/logo de terceiros): lateral limpa, Novo chat, busca, Assistente geral, clientes recentes com alerta vermelho/verde e operador no canto inferior esquerdo.
2. Conversa em coluna central, IA sem caixa pesada, operador em balão à direita, composer flutuante arredondado com anexar/microfone/enviar, arrastar/colar/anexar vários arquivos com chips, indicador de processamento, resposta progressiva e copiar mensagem.
3. Triagem em painel lateral direito que abre/fecha, pendências vermelhas, verde nos 100%, autosave e ficha CRM CB/mensagem WhatsApp em lista numerada.
4. Novo chat em branco com sugestões rápidas; correlação sem duplicar; só nome pergunta “Deseja criar um novo cliente?” antes de criar.
5. Clientes no Supabase: conversa, documentos originais privados vinculados ao `clientId`, quem enviou, data, pendência baixada, versão/duplicidade, histórico/auditoria.
6. Modo teste sem login (2026-12-21): tela abre direto, seletor local Cadinho/Allan como
   administrador com tudo liberado, sem Supabase Auth na tela. Não é segurança real; autenticação
   deve voltar antes de uso real. O Worker guarda `ALLAN_APP_SECRET` como secret binding e o
   Supabase confere o hash no RLS, sem expor chave/segredo ao navegador.
7. Assistente geral separado de cliente, com selo de contexto e botão para transformar resposta em orientação num cliente só com confirmação do operador.
8. Base de conhecimento estruturada e vazia de regras dinâmicas: admin para subir texto/arquivo com banco, produto, assunto, fonte, tipo/precedência, validade, anonimização e aprovação. Informações serão subidas depois por Cadinho/equipe autorizada.
9. IA Cloudflare Workers AI: Llama 3.3 70B nas tarefas importantes, modelo menor como reserva/simples, embeddings `@cf/baai/bge-m3` + pgvector para busca semântica, busca textual de apoio, resposta estruturada com fonte citada, guard “não localizado nas fontes atuais”, validação anti-invenção, fallback determinístico e registro aproximado de uso/cota. OCR/visão não é prometido nesta versão.
10. Dados migrados do D1 para o Supabase preservando `legacy_id` e `triage_data`; D1 não é apagado. Nenhum envio WhatsApp/e-mail e nenhum lançamento no CRM CB.

## Publicação em uma vez
1. Worker `allank`, mantendo bindings D1 `DB` e Workers AI `AI`.
2. Variáveis `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` (chave publicável; nunca secret/service_role)
   e secret binding `ALLAN_APP_SECRET` (valor fora do repositório; hash no Supabase).
3. Publicar no GitHub e fazer um único deploy do Worker.
4. Conferir `/api/config` com `configured:true` e `/api/health` com `mode:"supabase"`.
5. Abrir direto sem login; selecionar Cadinho ou Allan no canto inferior esquerdo.
6. Testar: abertura sem login, lista, Juliana 100%, Novo chat só com nome, documento original/download, chat geral sem cliente, base vazia sem inventar e orientação confirmada para cliente.

import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { emptyClient } from "../src/logic.js";
import { SupabaseStore } from "../src/store.js";

const operator = { id: "op-1", name: "Cadinho", email: "cadinho@exemplo.com", role: "admin", active: true, permissions: [] };
const operatorAllan = { id: "op-2", name: "Allan", email: "allan@exemplo.com", role: "consulta", active: true, permissions: [] };
function fakeSupabase({knowledgeRows=null,clientData=null,initialDocuments=[]}={}) {
  const calls = [];
  const memories = []; const generalMsgs=[];
  const documents = [...initialDocuments];
  const client = { id: "client-1", legacy_id: 2, name: "Juliana Teste Pereira",
    triage_data: clientData || { ...emptyClient(), nome: "Juliana Teste Pereira" }, progress: 5, updated_at: "2026-12-21T00:00:00Z" };
  const fetch = async (url, opts = {}) => {
    calls.push({ url, opts });
    const json = (body, status = 200) => new Response(JSON.stringify(body),
      { status, headers: { "content-type": "application/json" } });
    if (url.includes("/rest/v1/operators?")) return json([operator, operatorAllan]);
    if (url.includes("/rest/v1/clients?") && (!opts.method || opts.method === "GET")) return json([client]);
    if (url.endsWith("/rest/v1/clients") && opts.method === "POST") {
      const body = JSON.parse(opts.body);
      return json([{ id: "client-new", legacy_id: 99, ...body }]);
    }
    if (url.includes("/rest/v1/clients?") && opts.method === "PATCH") {
      const body = JSON.parse(opts.body);
      return json([{ ...client, triage_data: body.triage_data, progress: body.progress }]);
    }
    if (url.includes("/rest/v1/pendencies?") && (!opts.method || opts.method === "GET")) return json([]);
    if (url.includes("/rest/v1/messages") && opts.method === "POST") {
      const body = JSON.parse(opts.body);
      const rows = Array.isArray(body) ? body : [body];
      return json(rows.map((row, i) => ({ id: "msg-" + calls.length + "-" + i, ...row })));
    }
    if (url.includes("/rest/v1/messages?")) return json([]);
    if (url.includes("/storage/v1/object/client-documents/client-1/")) {
      if (opts.method === "POST") return json({ Key: "ok" });
      return new Response("pdf-original", { headers: { "content-type": "application/pdf" } });
    }
    if (url.includes("/rest/v1/documents?") && (!opts.method || opts.method === "GET")) {
      if (url.includes("id=eq.doc-1")) return json([{ id: "doc-1", client_id: "client-1",
        original_name: "04-comprovantes-renda.pdf", mime_type: "application/pdf",
        storage_path: "client-1/doc-1-04-comprovantes-renda.pdf" }]);
      return json(documents);
    }
    if (url.endsWith("/rest/v1/documents") && opts.method === "POST") {
      const body = JSON.parse(opts.body);
      const rows = Array.isArray(body) ? body : [body];
      const inserted = rows.map((row, i) => ({ id: "doc-" + (documents.length + i + 1), ...row }));
      documents.push(...inserted);
      return json(inserted);
    }
    if (url.includes("/rest/v1/rpc/match_knowledge")) return json([]);
    if (url.endsWith("/rest/v1/knowledge_entries") && opts.method === "POST")
      return json([{ id: "kb-new", ...JSON.parse(opts.body) }]);
    if (url.includes("/rest/v1/knowledge_entries?")) {
      const all = knowledgeRows ?? [{
      id: "kb-1", bank: "Caixa", topic: "FGTS", title: "Quesito teste",
      question: "Pode usar FGTS?", content: "Conteúdo de teste da base.", status: "active", approved_at: "2026-12-21T00:00:00Z", source_name: "Fonte teste", source_type:"help_card", source_precedence:1 }];
      const u = new URL(url);
      const limit = Number(u.searchParams.get("limit") || all.length);
      const offset = Number(u.searchParams.get("offset") || 0);
      return json(all.slice(offset, offset + limit));
    }
    if (url.includes("/rest/v1/general_messages?")) return json(url.includes("order=created_at.desc")?[...generalMsgs].reverse():generalMsgs);
    if (url.endsWith("/rest/v1/general_messages") && opts.method === "POST") {
      const row={ id: "g-" + calls.length, ...JSON.parse(opts.body) }; generalMsgs.push(row); return json([row]);
    }
    if (url.includes("/rest/v1/assistant_memories")) {
      if (!opts.method || opts.method === "GET")
        return json(memories.filter(m => m.active));
      const body = JSON.parse(opts.body);
      if (opts.method === "POST") { const row = { id: "mem-" + (memories.length + 1), ...body }; memories.push(row); return json([row]); }
      if (opts.method === "PATCH") {
        const id = decodeURIComponent(url.split("id=eq.")[1] || "");
        const row = memories.find(m => m.id === id);
        if (row) Object.assign(row, body);
        return json(row ? [row] : []);
      }
    }
    if (url.includes("/rest/v1/pending_client_creations")) return json([]);
    if (url.includes("/rest/v1/history")) return json([]);
    if (url.includes("/rest/v1/pendencies")) return json([]);
    return json({ message: "rota fake não simulada: " + url }, 500);
  };
  return { calls, env: { SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_teste",
    ALLAN_APP_SECRET: "segredo-de-aplicacao-teste", SUPABASE_FETCH: fetch } };
}
const req = (path, body, operatorChoice = "Cadinho") => new Request("https://allank.example" + path, {
  method: body ? "POST" : "GET",
  headers: { "x-allan-operator": operatorChoice, ...(body ? { "content-type": "application/json" } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});

test("Supabase: fetch nativo não perde o this no Workers (regressão Illegal invocation)", async () => {
  function thisSensitiveFetch(url) {
    if (this !== globalThis) {
      throw new TypeError("Illegal invocation: function called with incorrect `this` reference.");
    }
    assert.match(url, /\/rest\/v1\/operators/);
    return Promise.resolve(new Response(JSON.stringify({ id: "op-1" }),
      { headers: { "content-type": "application/json" } }));
  }
  const store = new SupabaseStore({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_teste",
    ALLAN_APP_SECRET: "segredo-de-aplicacao-teste",
    SUPABASE_FETCH: thisSensitiveFetch,
  }, "Cadinho");
  assert.deepEqual(await store.request("/rest/v1/operators?select=*"), { id: "op-1" });
});

test("modo teste: abre sem login, operador administrador e segredo só server-side", async () => {
  const { env, calls } = fakeSupabase();
  let r = await worker.fetch(new Request("https://allank.example/"), env);
  assert.equal(r.status, 200);
  const page = await r.text();
  assert.doesNotMatch(page, /loginOverlay|loginPassword|Criar meu login|Sou o primeiro administrador|auth\/v1/);
  assert.match(page, /administrador · teste sem login/);
  assert.match(page, /operatorSelect/);
  assert.match(page, /triHero/);
  assert.match(page, /Dados do cliente/);
  assert.match(page, /Processo e imóvel/);
  assert.match(page, /Copiar ficha CRM CB/);
  assert.match(page, /nextStep/);

  r = await worker.fetch(req("/api/config"), env);
  const config = await r.json();
  assert.equal(config.auth, "none-test");
  assert.equal(config.configured, true);
  assert.ok(!("supabasePublishableKey" in config));
  assert.ok(!JSON.stringify(config).includes("segredo-de-aplicacao-teste"));

  r = await worker.fetch(req("/api/me", null, "Allan"), env);
  const me = await r.json();
  assert.equal(me.operator.name, "Allan");
  assert.equal(me.operator.role, "admin");
  assert.equal(me.operator.active, true);
  assert.ok(me.operator.permissions.includes("operators.manage"));
  assert.ok(me.operator.permissions.includes("documents.download"));

  r = await worker.fetch(new Request("https://allank.example/api/clients"), env);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).clients[0].id, "client-1");
  assert.ok(calls.every(c => c.opts.headers.apikey === "sb_publishable_teste"));
  assert.ok(calls.every(c => c.opts.headers["x-allan-app-secret"] === "segredo-de-aplicacao-teste"));
  assert.ok(!calls.some(c => c.url.includes("/auth/v1/")));
});

test("Supabase: upload original fica vinculado ao cliente e download é do mesmo cliente", async () => {
  const { env, calls } = fakeSupabase();
  const dataBase64 = Buffer.from("pdf-original").toString("base64");
  let r = await worker.fetch(req("/api/message", {
    clientId: "client-1", text: "",
    files: [{ name: "04-comprovantes-renda.pdf", mime: "application/pdf", size: 12,
      text: "Comprovante de renda Juliana Teste Pereira", dataBase64 }],
  }), env);
  const j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.clientId, "client-1");
  assert.match(j.reply, /original guardado no cliente/);
  const upload = calls.find(c => c.url.includes("/storage/v1/object/client-documents/client-1/") && c.opts.method === "POST");
  assert.ok(upload);
  const docInsert = calls.find(c => c.url.endsWith("/rest/v1/documents") && c.opts.method === "POST");
  const doc = JSON.parse(docInsert.opts.body)[0];
  assert.equal(doc.client_id, "client-1");
  assert.equal(doc.uploaded_by, "op-1");
  assert.equal(doc.uploaded_by_name, "Cadinho");
  assert.equal(doc.doc_type, "rendaDoc");
  assert.equal(doc.classification, "rendaDoc");
  assert.equal(doc.requirement_code, "comprovantes_renda");
  assert.equal(doc.resolved_pendency_id, null);
  assert.equal(doc.metadata.pendency_resolution, "sem_pendencia_aberta_para_requisito");
  assert.match(doc.metadata.pendency_resolution_reason, /Não havia pendência aberta/);
  assert.equal(doc.extracted_text, "Comprovante de renda Juliana Teste Pereira");
  assert.equal(doc.version, 1);
  assert.ok(doc.sha256);
  assert.ok(doc.storage_path.startsWith("client-1/"));
  assert.match(j.reply, /sem pendência aberta para baixar/);
  assert.doesNotMatch(j.reply, /, pendência baixada\./);

  r = await worker.fetch(req("/api/clients/client-1/documents/doc-1/download"), env);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), "pdf-original");

  // Sem arquivo original, falha fechado: nada de registro sem storage_path.
  const before = calls.length;
  r = await worker.fetch(req("/api/message", {
    clientId: "client-1", text: "",
    files: [{ name: "04-comprovantes-renda.pdf", mime: "application/pdf", size: 12,
      text: "Comprovante de renda Juliana Teste Pereira" }],
  }), env);
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /Arquivo original ausente/);
  assert.ok(!calls.slice(before).some(c =>
    c.url.endsWith("/rest/v1/documents") && c.opts.method === "POST"));
});

test("7 PDFs de uma vez: poucas subrequests e reenvio não duplica documentos", async () => {
  const { env, calls } = fakeSupabase();
  const names = ["01-identificacao-cpf.pdf","02-comprovante-residencia.pdf",
    "03-certidao-estado-civil.pdf","04-comprovantes-renda.pdf","05-ctps-fgts.pdf",
    "06-imovel-matricula-vendedor.pdf","07-origem-confirmada.pdf"];
  const files = names.map((name, i) => ({ name, mime: "application/pdf", size: 20,
    text: "Bruno Teste Ficticio documento " + name,
    dataBase64: Buffer.from("pdf-ficticio-" + i).toString("base64") }));
  let before = calls.length;
  let r = await worker.fetch(req("/api/message", { clientId: "client-1", text: "", files }), env);
  let j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j));
  const firstCalls = calls.slice(before);
  assert.ok(firstCalls.length <= 22, "subrequests=" + firstCalls.length);
  assert.equal(firstCalls.filter(c => c.url.includes("/storage/v1/object/") && c.opts.method === "POST").length, 7);
  assert.equal(firstCalls.filter(c => c.url.endsWith("/rest/v1/documents") && c.opts.method === "POST").length, 1);
  assert.equal(JSON.parse(firstCalls.find(c => c.url.endsWith("/rest/v1/documents")).opts.body).length, 7);
  assert.equal(firstCalls.filter(c => c.url.endsWith("/rest/v1/history")).length, 2); // documentos em lote + triagem
  // Reenvio idêntico (retry): nenhum upload/insert novo, cliente não duplica.
  before = calls.length;
  r = await worker.fetch(req("/api/message", { clientId: "client-1", text: "", files }), env);
  j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j));
  assert.match(j.reply, /não dupliquei/);
  const retryCalls = calls.slice(before);
  assert.equal(retryCalls.filter(c => c.url.includes("/storage/v1/object/")).length, 0);
  assert.equal(retryCalls.filter(c => c.url.endsWith("/rest/v1/documents") && c.opts.method === "POST").length, 0);
  assert.equal(retryCalls.filter(c => c.url.endsWith("/rest/v1/clients") && c.opts.method === "POST").length, 0);
});

test("chat geral usa base de conhecimento sem contexto de cliente", async () => {
  const { env, calls } = fakeSupabase();
  const r = await worker.fetch(req("/api/general-message", { text: "Pode usar FGTS na Caixa?" }), env);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.match(j.reply, /Conteúdo de teste/); assert.doesNotMatch(j.reply,/Fontes da base|Fonte teste/); assert.equal(j.canUseAsOrientation,false);
  assert.ok(!calls.some(c => c.url.includes("/rest/v1/clients")));
  const general = calls.filter(c => c.url.endsWith("/rest/v1/general_messages"))
    .map(c => JSON.parse(c.opts.body));
  assert.equal(general.length, 2);
  assert.ok(general.every(m => m.operator_id === "op-1" && !("client_id" in m)));
});


test("chat geral FGTS estruturado: determinístico, sem fonte exibida", async () => {
  const { env, calls } = fakeSupabase();
  const models = [];
  env.AI = { run: async (model) => {
    models.push(model);
    if (model === "@cf/baai/bge-m3") return { data: [Array(1024).fill(0.01)] };
    return { response: JSON.stringify({ resposta: "Resposta só da base.", fontes: ["kb-1"] }) };
  }};
  const r = await worker.fetch(req("/api/general-message", { text: "Pode usar FGTS na Caixa?" }), env);
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.match(j.reply, /Conteúdo de teste/);
  assert.doesNotMatch(j.reply, /Fonte teste|Fontes da base/);
  assert.deepEqual(models, []);
  assert.equal(j.aiUsage, null);
  assert.ok(!calls.some(c => c.url.includes("/rest/v1/rpc/match_knowledge")));
});

test("base: salvar gera embedding e sem aprovação fica rascunho", async () => {
  const { env, calls } = fakeSupabase();
  env.AI = { run: async () => ({ data: [Array(1024).fill(0.02)] }) };
  const r = await worker.fetch(req("/api/knowledge", {
    title: "Quesito futuro", content: "Texto para subir depois.", bank: "Caixa",
    topic: "FGTS", approved: false, status: "active",
  }), env);
  assert.equal(r.status, 200);
  const insert = calls.find(c => c.url.endsWith("/rest/v1/knowledge_entries") && c.opts.method === "POST");
  const body = JSON.parse(insert.opts.body);
  assert.equal(body.status, "draft");
  assert.equal(body.approved_at, null);
  assert.match(body.embedding, /^\[0\.02/);
});


test("Assistente geral conversa com base vazia e só bloqueia regra dinâmica", async () => {
  const { env, calls } = fakeSupabase({ knowledgeRows: [] });
  const models = [];
  env.AI = { run: async (model, opts) => {
    models.push(model);
    assert.match(opts.messages[0].content, /conversar|conversando|Assistente geral/);
    assert.match(opts.messages[0].content, /Michelangelo/);
    assert.match(opts.messages[0].content, /caloroso/);
    assert.match(opts.messages[0].content, /Humor leve/);
    assert.match(opts.messages[0].content, /Uma pergunta por vez/);
    return { response: "Tô funcionando sim, Cadinho. Pode mandar." };
  }};
  let r = await worker.fetch(req("/api/general-message", { text: "olá, você está funcionando?" }), env);
  let j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.match(j.reply, /Tô funcionando sim/);
  assert.doesNotMatch(j.reply, /Não localizado nas fontes atuais/);
  assert.equal(j.mode, "conversation-ai");
  assert.ok(j.aiUsage?.model);
  assert.deepEqual(models, ["@cf/meta/llama-3.1-8b-instruct"]);
  assert.ok(!calls.some(c => c.url.includes("/rest/v1/knowledge_entries?")));

  r = await worker.fetch(req("/api/general-message", { text: "me ajuda a organizar minhas tarefas de hoje" }), env);
  j = await r.json();
  assert.match(j.reply, /Tô funcionando sim|organizar/);
  assert.doesNotMatch(j.reply, /Não localizado nas fontes atuais/);

  const beforeModels = models.length;
  r = await worker.fetch(req("/api/general-message", { text: "como usar o FGTS?" }), env);
  j = await r.json();
  assert.equal(j.mode, "dynamic-guard");
  assert.match(j.reply, /Não localizado nas fontes atuais/);
  assert.match(j.reply, /cadastre e aprove na base/);
  assert.match(j.reply, /aplique isso a algum cliente/);
  assert.equal(j.aiUsage, null);
  assert.equal(models.length, beforeModels); // campo estruturado: nenhum modelo inventa regra
});

test("Assistente geral: falha/quota da IA usa fallback conversacional claro", async () => {
  const { env } = fakeSupabase({ knowledgeRows: [] });
  env.AI = { run: async () => { throw new Error("quota"); } };
  let r = await worker.fetch(req("/api/general-message", { text: "olá, você está funcionando?" }), env);
  let j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.mode, "conversation-fallback");
  assert.match(j.reply, /Tô funcionando sim/);
  assert.doesNotMatch(j.reply, /Não localizado nas fontes atuais|consultei a base/i);

  r = await worker.fetch(req("/api/general-message", { text: "como usar a ferramenta?" }), env);
  j = await r.json();
  assert.match(j.reply, /Novo chat/);
  assert.match(j.reply, /Assistente geral/);
});

test("base operacional não libera regra dinâmica e resposta objeto não vira [object Object]", async () => {
  const rows = [
    { id:"kb-fgts-operacional", bank:"Caixa", topic:"conformidade", subject:"SICTD", title:"SICTD Caixa", question:"", content:"Trecho operacional parcial sobre FGTS e formulários.", status:"active", approved_at:"2026-12-21T00:00:00Z", source_name:"Perfil Operacional", source_type:"perfil_operacional", source_precedence:6 },
    { id:"kb-precedencia", bank:null, topic:"2. Precedência", subject:"2. Precedência", title:"2. Precedência", question:"Qual é a ordem de precedência das fontes?", content:"1. Help Card atual. 2. Módulo vivo do banco. 3. Normativos vigentes.", status:"active", approved_at:"2026-12-21T00:00:00Z", source_name:"Índice Mestre", source_type:"indice_mestre", source_precedence:6 },
  ];
  const { env } = fakeSupabase({ knowledgeRows: rows });
  env.AI = { run: async (model) => model === "@cf/baai/bge-m3"
    ? { data:[Array(1024).fill(0.01)] }
     : { response: { resposta:{ texto:"A ordem começa pelo Help Card atual e depois o módulo vivo do banco." }, fontes:["kb-precedencia"] } } };
  let r = await worker.fetch(req("/api/general-message", { text:"como usar o FGTS?" }), env);
  let j = await r.json();
  assert.equal(j.mode, "dynamic-guard");
  assert.match(j.reply, /Não localizado nas fontes atuais/);
  assert.deepEqual(j.knowledge, []);
  r = await worker.fetch(req("/api/general-message", { text:"Qual é a ordem de precedência das fontes?" }), env);
  j = await r.json();
  assert.match(j.reply, /Help Card atual/);
  assert.doesNotMatch(j.reply, /Índice Mestre|Fontes da base/);
  assert.doesNotMatch(j.reply, /\[object Object\]/);
  assert.deepEqual(j.knowledge, []);
  assert.doesNotMatch(j.reply, /Segundo a base de conhecimento:/);
});

test("Michelangelo: nome/memória sem citar base, lembra e esquece", async () => {
  const { env, calls } = fakeSupabase({ knowledgeRows: [] });
  env.AI = { run: async (model, opts) => model === "@cf/baai/bge-m3"
    ? { data:[Array(1024).fill(0.01)] }
    : { response: "Claro! Sou o Michelangelo e lembro do que você me pediu." } };
  let r = await worker.fetch(req("/api/general-message", { text:"seu nome agora é Michelangelo" }), env);
  let j = await r.json();
  assert.equal(j.mode, "memory");
  assert.match(j.reply, /Michelangelo! Gostei, Cadinho/);
  assert.deepEqual(j.knowledge, []);
  assert.doesNotMatch(j.reply, /Fontes da base/);
  assert.ok(!calls.some(c => c.url.includes("/rest/v1/knowledge_entries?")));

  r = await worker.fetch(req("/api/general-message", { text:"lembra que eu prefiro respostas curtas" }), env);
  j = await r.json();
  assert.equal(j.mode, "memory");
  assert.match(j.reply, /Guardado, Cadinho/);

  // Nova conversa: memória duradoura entra no prompt, sem fonte da base.
  let prompt = "";
  env.AI = { run: async (model, opts) => { prompt = opts.messages[0].content;
    return { response: "Pode deixar, Cadinho: resposta curta, como você prefere." }; } };
  r = await worker.fetch(req("/api/general-message", { text:"como você prefere responder pra mim?" }), env);
  j = await r.json();
  assert.match(prompt, /nome do assistente é Michelangelo/);
  assert.match(prompt, /prefiro respostas curtas/);
  assert.doesNotMatch(j.reply, /Fontes da base/);
  assert.deepEqual(j.knowledge, []);

  r = await worker.fetch(req("/api/general-message", { text:"esquece que eu prefiro respostas curtas" }), env);
  j = await r.json();
  assert.equal(j.mode, "memory");
  assert.match(j.reply, /esqueci/);
});

test("histórico longo de processo colado no Assistente geral vira cliente, sem citar base", async () => {
  const { env, calls } = fakeSupabase({ knowledgeRows: [] });
  env.AI = { run: async () => ({ response: "Leitura curta do analista." }) };
  const transcript = [
    "Histórico do processo para organizar:",
    "Cliente: Cliente Fictício Transcrição, CPF 33333333333, telefone (81) 93333-3333, e-mail ficticio.transcricao@exemplo.com.",
    "Banco pretendido: Caixa. Proposta em análise no SIOPI, laudo de engenharia emitido e aguardando conformidade.",
    "Imóvel em Recife/PE, matrícula localizada, vendedor identificado, contrato em preparação.",
    "Pendência atual: exigência de documento complementar do vendedor e conferência da assinatura.",
    "O processo passou por simulação, análise de renda, avaliação do imóvel e retorno da engenharia.",
    "Próxima etapa registrada no histórico: juntar o documento pendente, revisar a conformidade e acompanhar o retorno do banco.",
    "Também consta no histórico que a pasta foi organizada com comprador, vendedor e imóvel, sem duplicidade.",
  ].join("\n");
  assert.ok(transcript.length > 500);
  const r = await worker.fetch(req("/api/general-message", { text: transcript }), env);
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.context, "client");
  assert.ok(j.clientId);
  assert.match(j.reply, /Cliente Fictício Transcrição/);
  assert.doesNotMatch(j.reply, /Fontes da base|\[id=/);
  assert.ok(calls.some(c => c.url.endsWith("/rest/v1/clients") && c.opts.method === "POST"));
  assert.ok(!calls.some(c => c.url.includes("/rest/v1/knowledge_entries?")));
});

test("base com 341 entradas: pagina sem truncar geral e filtra outro banco", async () => {
  const filler = Array.from({length: 338}, (_, i) => ({
    id: "kb-fill-" + i, bank: "Caixa", topic: "Help Card — aba Caixa",
    subject: "Aquisição Residencial - SFH (SBPE)", product: "Aquisição Residencial - SFH (SBPE)",
    title: "Help Card Caixa — Aquisição Residencial - SFH (SBPE)", question: "",
    content: "Taxa: Balcão 11,49% a.a.\nPrazo: 120 a 420x",
    status: "active", approved_at: "2026-12-21T00:00:00Z",
    source_name: "Help Card da Julisa", source_type: "help_card", source_precedence: 1 }));
  const rows = [...filler,
    { id:"kb-geral-pasta", bank:null, topic:"pasta do cliente", subject:"estrutura",
      title:"Estrutura da pasta do cliente", question:"Como organizar a pasta do cliente?",
      content:"Pasta no nome do primeiro proponente: 01 COMPRADOR, 02 VENDEDOR, 03 IMOVEL.",
      status:"active", approved_at:"2026-12-21T00:00:00Z",
      source_name:"Instrução Mestre", source_type:"instrucao_mestre", source_precedence:6 },
    { id:"kb-itau-taxa", bank:"Itaú", topic:"Help Card — aba Itaú", subject:"Taxa",
      title:"Help Card Itaú — taxa de financiamento", question:"",
      content:"Taxa de financiamento Itaú no Help Card.",
      status:"active", approved_at:"2026-12-21T00:00:00Z",
      source_name:"Help Card da Julisa", source_type:"help_card", source_precedence:1 },
    { id:"kb-inter-taxa", bank:"Inter", topic:"Help Card — aba Inter", subject:"Taxa",
      title:"Help Card Inter — taxa de financiamento", question:"",
      content:"Taxa de financiamento Inter no Help Card.",
      status:"active", approved_at:"2026-12-21T00:00:00Z",
      source_name:"Help Card da Julisa", source_type:"help_card", source_precedence:1 }];
  assert.equal(rows.length, 341);
  const { env, calls } = fakeSupabase({ knowledgeRows: rows });
  env.AI = { run: async (model, opts) => {
    if (model === "@cf/baai/bge-m3") return { data:[Array(1024).fill(0.01)] };
    const prompt = opts.messages.at(-1).content;
    // A IA só pode receber trecho do banco perguntado (ou geral).
    assert.doesNotMatch(prompt, /Help Card Itaú|Help Card Inter/);
    const id = (prompt.match(/\[id=([^;]+);/) || [])[1];
    return { response: JSON.stringify({ resposta:"Pela fonte da base, é isso.", fontes:[id] }) };
  }};
  // Entrada geral depois da posição 200 precisa ser encontrada (paginação).
  let r = await worker.fetch(req("/api/general-message",
    { text:"Como organizar a pasta do cliente?" }), env);
  let j = await r.json();
  assert.deepEqual(j.knowledge, []);
  assert.doesNotMatch(j.reply, /Fontes da base|Instrução Mestre/);
  const pages = calls.filter(c => c.url.includes("/rest/v1/knowledge_entries?"));
  assert.ok(pages.some(c => c.url.includes("offset=200")), "busca paginou além de 200");
  // Dinâmica Caixa cita Help Card Caixa, sem trecho Itaú/Inter.
  r = await worker.fetch(req("/api/general-message",
    { text:"Qual a taxa de financiamento na Caixa pelo Help Card?" }), env);
  j = await r.json();
  assert.equal(j.mode, "knowledge", JSON.stringify(j));
  assert.deepEqual(j.knowledge, []);
  assert.match(j.reply, /11,49%/);
  assert.doesNotMatch(j.reply, /Help Card|Fontes da base/);
  assert.doesNotMatch(j.reply, /Itaú|Inter/);
});

test("reler documentos guardados atualiza Bruno para 100% sem duplicar", async () => {
  const docsData = { ...emptyClient(), nome: "Bruno Teste Ficticio", cpf: "22222222222",
    nascimento: "1991-05-10", telefone: "81922222222", email: "bruno.teste@exemplo.com",
    origem: "WhatsApp", corretor: "Quinto Andar", quintoAndar: "Sim", estadoCivil: "Solteiro(a)",
    conjugeRenda: "Não se aplica", tipoRenda: "CLT", valorImovel: "520000", entrada: "130000",
    fgts: "70000", banco: "Caixa", docs: emptyClient().docs.map(d => ({ ...d, done: true })) };
  const texts = [
    "Composicao de renda: somente Bruno compoe renda",
    "Renda mensal CLT: R$ 9500",
    "Cidade do imovel: Recife/PE Valor do imovel: R$ 520000",
    "Prazo pretendido: 360 meses Corretor: sem corretor Quinto Andar: nao",
  ];
  const { env, calls } = fakeSupabase({ clientData: docsData,
    initialDocuments: texts.map((extracted_text, i) => ({ id: "doc-" + i, client_id: "client-1",
      original_name: "doc-" + i + ".pdf", doc_type: "", classification: "", extracted_text })) });
  const r = await worker.fetch(req("/api/message", { clientId: "client-1",
    text: "Michelangelo, atualiza o Bruno a partir dos documentos já guardados" }), env);
  const j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j));
  assert.match(j.reply, /reli 4 documento\(s\) já guardado\(s\)/);
  assert.match(j.reply, /Pendências \(0\)|sem pendências|Triagem completa/);
  const patch = calls.find(c => c.url.includes("/rest/v1/clients?") && c.opts.method === "PATCH");
  const saved = JSON.parse(patch.opts.body);
  assert.equal(saved.progress, 100);
  assert.equal(saved.triage_data.composicaoRenda, "Só o 1º proponente");
  assert.equal(saved.triage_data.renda, "9500");
  assert.equal(saved.triage_data.cidade, "Recife");
  assert.equal(saved.triage_data.prazo, "360");
  assert.equal(saved.triage_data.quintoAndar, "Não");
  assert.equal(saved.triage_data.corretor, "Sem corretor");
  assert.equal(calls.filter(c => c.url.endsWith("/rest/v1/documents") && c.opts.method === "POST").length, 0);
  assert.equal(calls.filter(c => c.url.endsWith("/rest/v1/clients") && c.opts.method === "POST").length, 0);
});

test("pesquisa estruturada: Caixa/Itaú/Inter taxa, prazo, FGTS, continuação e fonte só a pedido", async () => {
  const mk=(id,bank,product,content)=>({id,bank,product,topic:"Help Card",subject:product,
    title:`Help Card ${bank} — ${product}`,question:"",content,status:"active",
    approved_at:"2026-12-21T00:00:00Z",source_name:"Help Card da Julisa",source_type:"help_card",source_precedence:1});
  const rows=[
    mk("cx","Caixa","Aquisição Residencial - SFH (SBPE)","Taxa: SBPE\nPré-fixada:\nBalcão 11,49% a.a.\nRelacionamento 11,29% a.a.\nPrazo: 120 a 420x\nLTV: 80%"),
    mk("cx-leilao","Caixa","Imóveis CAIXA/AMV (Leilão / Adjudicados)","Taxa: 99,99% a.a.\nPrazo: 1 a 2x"),
    mk("it","Itaú","Aquisição Residencial - SFH / SFI: PF","Taxa: SAC PF (a.a. + TR):\n• Private: 12,89%\n• Não correntista (NCC): 14,85%\nPrazo Máx.: 12 a 420\nLTV: 80%"),
    mk("in","Inter","Aquisição Residencial - Pessoa Física","Taxa (1): NOVA TAXA: 10,49% + IPCA\nPrazo: 24 a 420\nLTV: 75%"),
    {id:"fg1",bank:null,product:null,topic:"Help Card — aba FGTS",subject:"Principais Modalidades de Utilização",
     title:"Help Card FGTS",question:"",content:"Manual: x\nPrincipais Modalidades: 1. Aquisição de imóvel residencial. 2. Amortização ou liquidação. 3. Pagamento parcial das prestações.",
     status:"active",approved_at:"2026-12-21T00:00:00Z",source_name:"Help Card da Julisa",source_type:"help_card",source_precedence:1},
    {id:"fg2",bank:null,product:null,topic:"Help Card — aba FGTS",subject:"Requisitos do Trabalhador",
     title:"Help Card FGTS",question:"",content:"Manual: x\nRequisitos do Trabalhador: 1. Ter 3 anos de trabalho sob o regime do FGTS.",
     status:"active",approved_at:"2026-12-21T00:00:00Z",source_name:"Help Card da Julisa",source_type:"help_card",source_precedence:1}];
  const { env } = fakeSupabase({ knowledgeRows: rows });
  const ask=async text=>{const r=await worker.fetch(req("/api/general-message",{text}),env);return r.json();};
  let j=await ask("Qual a taxa da Caixa?"); assert.match(j.reply,/11,49%/); assert.doesNotMatch(j.reply,/99,99|Fontes|Help Card/);
  j=await ask("E no Itaú?"); assert.match(j.reply,/Itaú/); assert.match(j.reply,/12,89%/); assert.doesNotMatch(j.reply,/Caixa|11,49/);
  j=await ask("Qual a taxa do Inter?"); assert.match(j.reply,/10,49% \+ IPCA/);
  j=await ask("Qual a taxa do Inter?"); assert.match(j.reply,/10,49% \+ IPCA/);
  j=await ask("Qual o prazo máximo do Itaú?"); assert.match(j.reply,/12 a 420 meses/);
  j=await ask("E na Caixa?"); assert.match(j.reply,/120 a 420 meses/);
  const f1=await ask("Como usar o FGTS?"); const f2=await ask("Como usar o FGTS?");
  assert.equal(f1.reply,f2.reply); assert.match(f1.reply,/Aquisição de imóvel/); assert.match(f1.reply,/3 anos/);
  j=await ask("Qual a fonte?"); assert.match(j.reply,/Help Card da Julisa/);
});

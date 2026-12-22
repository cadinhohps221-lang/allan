import { HTML } from "./ui.js";
import { D1Store, SupabaseStore, HttpError } from "./store.js";
import { emptyClient, extract, classifyDoc, pendencias, progress, correlate, ficha, whatsappMsg, norm, normalizeClientData, detectIntent, isExplicitAllClientsQuestion, dynamicAnswer, analystReply, clientsOverview, divergences, validateAiText, phaseOf, okItems, nextQuestion, parseOnlyName, confirmationAnswer, isGreeting, isGeneralKnowledgeQuestion, isGenericClientName, classifyContext, isConversationalGeneral, isDynamicQuestion, needsKnowledge, parseMemoryCommand, generalFallbackReply, dynamicGuardReply, validateGeneralAiText, isClientNavigationCommand, greetingReply, parseClientFolderCommand, parseClientFieldUpdate, parseBirthDate, parseClientTargetName, matchClientByName, shortSpokenReply, parseKnowledgeQuery, structuredKnowledgeReply, simulateAutonomousRateUpdate, isFictionalSimulationCommand, fictionalSimulationResetReply } from "./logic.js";

const capFirst = s => s ? s[0].toUpperCase()+s.slice(1) : s;
const json = (o, status=200) => new Response(JSON.stringify(o), {status, headers:{"content-type":"application/json; charset=utf-8"}});
export const SETUP = "Configuração do Cloudflare: no Worker allank, em Settings > Bindings, adicione um banco D1 com o nome DB (crie o banco se ainda não existir) e faça redeploy. As tabelas são criadas automaticamente no primeiro acesso; não precisa rodar migration manualmente. Workers AI com nome AI é opcional.";
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS clients (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  "CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER NOT NULL REFERENCES clients(id), role TEXT NOT NULL, operator TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  "CREATE TABLE IF NOT EXISTS attachments (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER NOT NULL REFERENCES clients(id), message_id INTEGER, name TEXT NOT NULL, mime TEXT NOT NULL DEFAULT '', size INTEGER NOT NULL DEFAULT 0, doc_type TEXT NOT NULL DEFAULT '', extracted_text TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  "CREATE INDEX IF NOT EXISTS idx_messages_client ON messages(client_id,id)",
  "CREATE INDEX IF NOT EXISTS idx_attachments_client ON attachments(client_id,id)",
  "CREATE TABLE IF NOT EXISTS pending_client_creations (session_key TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
];
const schemaReadyFor = new WeakSet();
export async function ensureSchema(env){
  if(schemaReadyFor.has(env.DB)) return;
  // Cria as tabelas se a migration D1 ainda não foi aplicada (causa do erro
  // "no such table: clients" no primeiro deploy). Idempotente.
  if(typeof env.DB.batch === "function") await env.DB.batch(SCHEMA.map(sql=>env.DB.prepare(sql)));
  else for(const sql of SCHEMA) await env.DB.prepare(sql).run();
  schemaReadyFor.add(env.DB);
}
export const PERSONALITY = [
 "Personalidade: você é Michelangelo, analista da Agilizar, falando como um parceiro de equipe próximo — parecido com o Ludo: caloroso, direto, informal sem perder profissionalismo.",
 "Português brasileiro natural, frases curtas. Reaja primeiro ao que a pessoa acabou de dizer; não comece com roteiro de atendimento.",
 "Uma pergunta por vez. Humor leve só quando cabe. Chame o operador pelo nome quando souber, sem repetir em toda frase.",
 "Nunca diga: 'como posso ajudá-lo hoje?', 'qual é a primeira coisa que você precisa resolver ou discutir hoje?', 'é um prazer trabalhar com você', 'estou aqui para te ajudar' ou qualquer frase corporativa/robótica desse tipo.",
 "Tom de referência: 'Boa, Cadinho. E aí, o que pegou?' · 'Entendi. Vamos por partes.' · 'Isso aí já adiantou bem. Falta só...' · 'Beleza, já deixei organizado.'",
 "Saudação/agradecimento: responda curto e humano, variando, sem se reapresentar no meio da conversa (nada de 'Sou o Michelangelo' salvo se perguntarem quem você é) e sem listar capacidades sem pedirem. Avanço: comemore em uma frase. Pendência: sem bronca, diga o que falta e o próximo passo.",
 "Comando operacional (abrir cliente/pasta, atualizar um campo): confirme curto o que fez, sem citar fonte e sem listar todas as pendências salvo pedido explícito. Na voz, pendências ficam escritas na tela; fale só confirmação/resumo de uma frase.",
 "Em cliente/processo, mantenha o rigor Agilizar: situação atual, o que já está ok, pendências e próximo passo quando fizer sentido. Nunca invente dado nem regra."
].join(" ");
const AI_SYSTEM = [
 PERSONALITY,
 "Você é o Analista de Processos da Agilizar Processos Imobiliários, analista completo de processos de financiamento imobiliário. Responda em pt-BR, direto e curto (no máximo 5 linhas).",
 "A triagem determinística fornecida é a fonte de verdade: nunca contradiga, nunca sobrescreva campo, nunca invente dado, nome, valor, taxa, parcela, percentual, prazo aprovado, FGTS, MCMV, enquadramento ou regra de banco.",
 "Regra dinâmica só com fonte vigente (Help Card atual, módulo do banco, normativo, tela ou retorno oficial). Sem fonte acessível aqui, diga: não localizado nas fontes atuais; a confirmar. Não prometa aprovação, taxa, prazo, contrato, registro ou liberação. Simulação não é aprovação.",
 "Identifique cliente, origem, banco pretendido e fase pelo contexto; não faça o analista repetir informação já disponível. Pergunte só o necessário para destravar, uma pergunta por vez.",
 "Distinga fato conferido em documento de dado apenas relatado. Aponte divergência entre documento e texto quando ela estiver no contexto.",
 "Não repita a lista de pendências nem a ficha: elas já vão na resposta. Sua parte é só a leitura do analista: o que a situação significa e qual o próximo passo prático.",
 "Quando listar itens, use lista numerada. Não misture clientes.",
].join("\n");

export const AI_MODELS = {
  muse: "muse-spark-1.3",
  important: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  simple: "@cf/meta/llama-3.1-8b-instruct",
  embedding: "@cf/baai/bge-m3",
  whisper: "@cf/openai/whisper-large-v3-turbo",
  whisperFallback: "@cf/openai/whisper",
};
// Transcrição no servidor (Workers AI Whisper, pt): o navegador grava o
// áudio da frase inteira (com pausas) e manda base64; sem caixinha de
// transcrição na tela. Vocabulário da Agilizar + nomes de clientes vão no
// initial_prompt para acertar termos/nomes. Falha aqui => cliente cai no
// WebSpeech do navegador (fallback), nunca perde a fala em silêncio.
export async function transcribeAudio(env,{audio,mime="",names=[]}={}){
  if(!env.AI) throw new HttpError(503,"Workers AI não configurado neste Worker.");
  const b64=String(audio||"").replace(/^data:[^;]+;base64,/,"").trim();
  if(!b64||!/^[A-Za-z0-9+/=\s]+$/.test(b64)) throw new HttpError(400,"áudio ausente ou inválido");
  if(b64.length>12_000_000) throw new HttpError(413,"áudio muito longo; fale em frases mais curtas");
  const cleanNames=[...new Set((Array.isArray(names)?names:[]).map(n=>String(n||"").trim()).filter(Boolean))].slice(0,30);
  const initialPrompt=[
    "Conversa em português brasileiro sobre financiamento imobiliário na Agilizar Processos Imobiliários.",
    "Michelangelo, Cadinho, Allan, triagem, pendências, pasta do cliente, data de nascimento, CPF, telefone, WhatsApp,",
    "Caixa, Itaú, Inter, Bradesco, Santander, Banco do Brasil, BRB, FGTS, MCMV, SIOPI, SICAQ, SICTD,",
    "Quinto Andar, iSolve, CRM CB, matrícula, certidão, CTPS, comprovante de renda, cônjuge, proponente.",
    cleanNames.length?("Clientes: "+cleanNames.join(", ")+"."):"",
  ].filter(Boolean).join(" ");
  try{
    const r=await env.AI.run(AI_MODELS.whisper,{
      audio:b64,language:"pt",task:"transcribe",initial_prompt:initialPrompt});
    const text=String(r?.text??r?.result?.text??"").trim();
    if(text) return {text,model:AI_MODELS.whisper,language:"pt"};
    throw new Error("transcrição vazia");
  }catch(e){
    // Reserva: Whisper clássico recebe bytes; sem language/initial_prompt.
    const bin=atob(b64.replace(/\s+/g,""));
    const bytes=new Array(bin.length);
    for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
    const r=await env.AI.run(AI_MODELS.whisperFallback,{audio:bytes});
    const text=String(r?.text??r?.result?.text??"").trim();
    if(!text) throw e;
    return {text,model:AI_MODELS.whisperFallback,language:"pt"};
  }
}
const approxTokens = value => Math.max(1, Math.ceil(String(value || "").length / 4));
export function aiUsage(model, input, output) {
  const inputTokens = approxTokens(input), outputTokens = approxTokens(output);
  // Cloudflare publishes Neuron rates for the 70B model; other models are
  // recorded by tokens only, never presented as an exact bill/quota balance.
  const neurons = model === AI_MODELS.important
    ? Math.round(inputTokens * 26668 / 1e6 + outputTokens * 204805 / 1e6) : null;
  return { model, input_tokens_approx: inputTokens, output_tokens_approx: outputTokens,
    neurons_approx: neurons, free_daily_neurons: 10000 };
}
export const hasChatAi = env => Boolean(env?.MODEL_API_KEY || env?.AI);
// Cérebro principal opcional: Meta Model API (Muse Spark), só quando o
// secret MODEL_API_KEY existe no Worker. A chave nunca vai para código,
// navegador, resposta ou log; qualquer falha cai no Workers AI abaixo.
async function runMetaAi(env, {important, messages, maxTokens, temperature}) {
  const key = String(env?.MODEL_API_KEY || "").trim();
  if (!key) return null;
  try {
    const r = await fetch("https://api.meta.ai/v1/chat/completions", {
      method: "POST",
      headers: {authorization: `Bearer ${key}`, "content-type": "application/json"},
      body: JSON.stringify({
        model: AI_MODELS.muse,
        messages,
        // Reasoning tokens contam no teto: folga para não cortar a resposta.
        max_tokens: Math.max(maxTokens, 1) + 1200,
        temperature,
        reasoning_effort: important ? "low" : "minimal",
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!r.ok) return null;
    const data = await r.json().catch(() => null);
    const raw = data?.choices?.[0]?.message?.content ?? "";
    const text = (typeof raw === "string" ? raw : JSON.stringify(raw)).trim();
    if (!text) return null;
    const usage = data?.usage || {};
    return {text, usage: {
      provider: "meta-model-api", model: data?.model || AI_MODELS.muse,
      input_tokens_approx: usage.prompt_tokens ?? approxTokens(JSON.stringify(messages)),
      output_tokens_approx: usage.completion_tokens ?? approxTokens(text),
      neurons_approx: null, free_daily_neurons: null,
    }};
  } catch { return null; }
}
export async function runAi(env, {important = true, messages, maxTokens = 500, temperature = 0.15}) {
  const meta = await runMetaAi(env, {important, messages, maxTokens, temperature});
  if (meta) return meta;
  if (!env.AI) return null;
  const models = important ? [AI_MODELS.important, AI_MODELS.simple] : [AI_MODELS.simple, AI_MODELS.important];
  for (const model of models) {
    try {
      const r = await env.AI.run(model, {messages, max_tokens: maxTokens, temperature});
      const raw = r.response ?? r.result ?? "";
      const text = (typeof raw === "string" ? raw : JSON.stringify(raw)).trim();
      if (text) return {text, usage: {...aiUsage(model, JSON.stringify(messages), text), provider: "cloudflare-workers-ai"}};
    } catch { /* reserva/fallback determinístico */ }
  }
  return null;
}
export async function embedText(env, text) {
  if (!env.AI || !String(text || "").trim()) return null;
  try {
    const r = await env.AI.run(AI_MODELS.embedding, {text: [String(text).slice(0, 12000)]});
    const vector = r?.data?.[0] || r?.result?.data?.[0] || null;
    return Array.isArray(vector) && vector.length === 1024 ? vector : null;
  } catch { return null; }
}
function parseJsonObject(text) {
  const raw = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(raw); } catch {
    const start = raw.indexOf("{"), end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try { return JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
  }
}
function aiTextValue(value){
  if(typeof value==="string") return value.trim();
  if(Array.isArray(value)) return value.map(aiTextValue).filter(Boolean).join("\n");
  if(value&&typeof value==="object"){
    const preferred=["resposta","texto","conteudo","content","leitura","proximo_passo"];
    const parts=preferred.filter(k=>k in value).map(k=>aiTextValue(value[k])).filter(Boolean);
    if(parts.length) return parts.join("\n");
    return Object.values(value).map(aiTextValue).filter(Boolean).join("\n");
  }
  return value==null?"":String(value).trim();
}
function isAuthoritativeDynamicEntry(entry){
  const type=String(entry?.source_type||"").toLowerCase();
  if(["help_card","bank_module","normative","screen","official_return"].includes(type)) return true;
  if(Number(entry?.source_precedence)>0&&Number(entry.source_precedence)<=5) return true;
  const topic=`${entry?.topic||""} ${entry?.subject||""} ${entry?.title||""}`.toLowerCase();
  return Boolean(entry?.bank)&&/fgts|mcmv|taxa|parcela|cet|juros|enquadramento|elegib|aprov|prazo|percentual|subsidio/.test(topic);
}
async function aiReply(env, {question, deterministic, data, history=[], clients=[], intent, operator=""}){
  // Intenções em que a resposta determinística já é completa e segura:
  // IA não entra (não pode inventar regra nem estragar ficha/mensagem copiável).
  if(!hasChatAi(env)||["dynamic","ficha","whatsapp","list"].includes(intent)) return deterministic;
  const context={
    cliente:data?{...data,docs:(data.docs||[]).map(d=>({documento:d.title,recebido:d.done}))}:null,
    fase:data?phaseOf(data):undefined,
    percentual:data?progress(data):undefined,
    jaEstaOk:data?okItems(data):undefined,
    pendencias:data?pendencias(data):undefined,
    perguntaParaDestravar:data?nextQuestion(data):undefined,
    clientes:data?undefined:clients.map(c=>({nome:c.data.nome,percentual:c.progress,pendencias:c.pendencias,banco:c.data.banco||"a definir"})),
    historicoRecente:history.slice(-10).map(m=>({de:m.role==="user"?"equipe":"analista",texto:String(m.text||"").slice(0,600)})),
  };
  const messages=[
    {role:"system",content:AI_SYSTEM+(operator?`\nOperador nesta conversa: ${operator}.`:"")+"\nResponda somente JSON válido: {\"leitura\":\"...\",\"proximo_passo\":\"...\"}. Sem markdown."},
    {role:"user",content:`Mensagem da equipe: ${question||"(documentos anexados)"}\n\nContexto completo (fonte de verdade):\n${JSON.stringify(context)}\n\nResposta determinística já montada (não repita):\n${deterministic.slice(0,3000)}\n\nEscreva só a leitura do analista, curta, sem inventar nada.`}];
  const important = intent !== "question" || Boolean(data) || String(question || "").length > 180;
  const result = await runAi(env, {important, messages, maxTokens:350, temperature:0.15});
  if (!result) return deterministic;
  const parsed = parseJsonObject(result.text);
  const candidate = parsed ? [parsed.leitura, parsed.proximo_passo ? "Próximo passo: "+parsed.proximo_passo : ""].filter(Boolean).join("\n") : result.text;
  const txt = validateAiText(candidate, data);
  return txt ? deterministic+"\n\nLeitura do analista:\n"+txt : deterministic;
}

async function generalKnowledgeReply(env, store, text){
  const operatorName=store.requestedOperator||store.operator?.name||"";
  const dynamic=isDynamicQuestion(text);
  const conversational=isConversationalGeneral(text);
  // Nome/personalidade/memória/saudação/papo: conversa, sem buscar nem citar
  // base. Base só quando a pergunta pede regra/procedimento/fonte.
  let history=[];
  if(store.mode==="supabase"){
    try{ history=(await store.generalMessages()).slice(-12); }catch{ history=[]; }
  }
  const parsed=parseKnowledgeQuery(text,history);
  const shouldSearch=needsKnowledge(text)||parsed.continuation||parsed.asksSource;
  const searchText=parsed.field?`${parsed.field} ${parsed.product} ${parsed.bank||""}`:text;
  const embedding=shouldSearch&&store.mode==="supabase"&&!parsed.field?await embedText(env,searchText):null;
  let entries=shouldSearch?await store.searchKnowledge(searchText,embedding,parsed):[];
  entries=entries.filter(e=>(e.score??99)>=10||
    (isAuthoritativeDynamicEntry(e)&&(e.score??0)>=6));
  if(store.mode==="supabase")
    await store.addGeneralMessage("user",text,[],{embedding_model:embedding?AI_MODELS.embedding:null});
  const simCmd=isFictionalSimulationCommand(text);
  if(simCmd){
    const sim=simCmd==="run"?simulateAutonomousRateUpdate():null;
    const reply=sim?sim.reply:fictionalSimulationResetReply();
    if(store.mode==="supabase") await store.addGeneralMessage("assistant",reply,[],{mode:"fictional-simulation"});
    return {reply,entries:[],usage:null,mode:"fictional-simulation",canUseAsOrientation:false,
      spokenReply:sim?sim.spokenReply:reply,simulation:sim};
  }
  const historyMessages=history
    .filter(m=>!String(m.text||"").includes("[object Object]") &&
      !String(m.text||"").startsWith("Segundo a base de conhecimento:"))
    .map(m=>({role:m.role==="user"?"user":"assistant",
    content:String(m.text||"").slice(0,900)})).filter(m=>m.content);
  const memories=store.mode==="supabase"?await store.memories():[];
  const memoryBlock=memories.length?"\nMemória duradoura do operador/empresa (use naturalmente, NÃO cite como fonte da base; em regra dinâmica, fonte vigente vence a memória e a divergência deve ser apontada):\n"+memories.map(m=>"- "+m.content).join("\n"):"";
  let reply, usage=null, mode="conversation";
  const memoryCmd=parseMemoryCommand(text);
  if(memoryCmd&&store.mode==="supabase"){
    if(memoryCmd.action==="save"){
      await store.saveMemory(memoryCmd);
      reply=memoryCmd.name
        ? `${memoryCmd.name}! Gostei${operatorName?", "+operatorName:""}. Pode deixar que já guardei: a partir de agora sou o ${memoryCmd.name}, seu analista aqui na Agilizar.`
        : `Guardado${operatorName?", "+operatorName:""}. Vou lembrar disso nas próximas conversas: ${memoryCmd.content}`;
    }else{
      const n=await store.forgetMemory(memoryCmd.match);
      reply=n?`Pronto, esqueci ${n===1?"isso":n+" memórias"}. Se quiser, me conta de novo do jeito certo que eu guardo.`:"Não achei essa memória por aqui. Me diz com outras palavras o que você quer que eu esqueça?";
    }
    await store.addGeneralMessage("assistant",reply,[],{mode:"memory"});
    return {reply,entries:[],usage:null,mode:"memory",canUseAsOrientation:false,spokenReply:shortSpokenReply(reply,text)};
  }
  if(isGreeting(text)){
    reply=greetingReply(text,operatorName,history.length);
    if(store.mode==="supabase") await store.addGeneralMessage("assistant",reply,[],{mode:"conversation"});
    return {reply,entries:[],usage:null,mode:"conversation",canUseAsOrientation:false,spokenReply:shortSpokenReply(reply,text)};
  }
  const structured=structuredKnowledgeReply(entries,parsed);
  if(parsed.asksSource){
    const used=structured?.used||entries.slice(0,1);
    reply=used.length?`A fonte é: ${[...new Set(used.map(e=>e.source_name||e.title))].join("; ")}.`:
      "Não localizado nas fontes atuais; a confirmar.";
    if(store.mode==="supabase") await store.addGeneralMessage("assistant",reply,used.map(e=>e.id),{mode:"source"});
    return {reply,entries:[],usage:null,mode:"source",canUseAsOrientation:false,spokenReply:reply};
  }
  if(structured){
    if(store.mode==="supabase") await store.addGeneralMessage("assistant",structured.reply,structured.used.map(e=>e.id),{mode:"knowledge-structured"});
    return {reply:structured.reply,entries:[],usage:null,mode:"knowledge",canUseAsOrientation:false,spokenReply:shortSpokenReply(structured.reply,text)};
  }
  if(parsed.field&&parsed.field!=="fgts"&&parsed.bank){
    reply=`Não localizado nas fontes atuais para ${parsed.bank} nesse produto/campo; a confirmar.`;
    if(store.mode==="supabase") await store.addGeneralMessage("assistant",reply,[],{mode:"dynamic-guard"});
    return {reply,entries:[],usage:null,mode:"dynamic-guard",canUseAsOrientation:false,spokenReply:reply};
  }
  const dynamicEntries=dynamic?entries.filter(isAuthoritativeDynamicEntry):entries;
  if(dynamic&&!dynamicEntries.length){
    mode="dynamic-guard";
    reply=dynamicGuardReply();
  }else if(entries.length){
    // Dinâmica: só trechos fortes perto do topo (sem trecho fraco de outro
    // tema/banco); a busca já exclui outro banco quando um banco é citado.
    const topScore=dynamicEntries[0]?.score??0;
    const usableEntries=dynamic
      ?dynamicEntries.filter(e=>(e.score??0)>=Math.max(10,topScore*0.45)).slice(0,3)
      :entries.slice(0,3);
    mode="knowledge";
    const sourceLine=e=>`${e.bank?e.bank+" — ":""}${e.title} — Fonte: ${e.source_name||e.source_type||"base cadastrada"}${e.valid_until?" (válida até "+e.valid_until+")":""}`;
    const cleanExcerpt=e=>String(e.content||"")
      .split("\n").map(x=>x.replace(/^[-#*>\s]+/,"").trim())
      .filter(x=>x&&!/^(nota|fonte|versão|atualizado)/i.test(x))
      .slice(0,3).join(" ").replace(/\s+/g," ").slice(0,300);
    reply=cleanExcerpt(usableEntries[0]);
    const result=await runAi(env,{important:true,maxTokens:650,temperature:0.1,messages:[
      {role:"system",content:PERSONALITY+memoryBlock+" Você é o Analista de Processos em chat geral, sem nenhum dado de cliente. Responda em pt-BR, em linguagem clara e direta, no máximo 8 linhas, sem copiar trechos crus da base, sem despejar texto irrelevante, sem mencionar fonte/base e respondendo direto o valor/regra perguntado. Use o histórico só para manter o contexto da conversa; nunca cite nome/dado de cliente que apareça no histórico numa pergunta geral/procedimento. Responda somente JSON válido {\"resposta\":\"...\",\"fontes\":[\"id\"]}. Para regra dinâmica/factual de banco, taxa, parcela, CET, FGTS, MCMV, prazo, elegibilidade, aprovação ou peculiaridade bancária, use só os trechos fornecidos e cite no campo fontes os IDs exatos fornecidos (copie o id inteiro); se não estiver no trecho, diga: não localizado nas fontes atuais; a confirmar. Para saudação, organização do trabalho, uso da ferramenta ou ajuda genérica, converse normalmente e não force a base. Não invente dado nem regra. Liste em números quando listar."},
      ...(text.length>25?[]:historyMessages),
      {role:"user",content:`${operatorName?`Operador: ${operatorName}\n`:""}Mensagem: ${text}\n\nTrechos aprovados da base:\n${usableEntries.map(e=>`[id=${e.id}; banco=${e.bank||"geral"}; produto=${e.product||"geral"}; assunto=${e.subject||e.topic}] ${e.title}: ${String(e.content||"").slice(0,1400)}`).join("\n\n")}`} ]});
    if(result){
      const parsed=parseJsonObject(result.text);
      const allowed=new Set(usableEntries.map(e=>String(e.id)));
      let cited=Array.isArray(parsed?.fontes)?parsed.fontes.map(String).filter(id=>allowed.has(id)):[];
      if(!cited.length) cited=[...allowed].filter(id=>result.text.includes(id));
      const candidate=(aiTextValue(parsed?.resposta)||result.text).replace(/\[object Object\]/g,"").trim();
      const txt=validateGeneralAiText(candidate.replace(/\n+Fontes da base:[\s\S]*$/,"").replace(/\nFontes:.*$/gm,"").replace(/\[id=[^\]]+\]/g,"").replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,"").replace(/\n{3,}/g,"\n\n"),text);
      // Regra dinâmica só sai da IA com fonte citada; conversa geral pode
      // responder sem citar, e fonte citada é anexada para conferência.
      if(txt&&(cited.length||!dynamic)){
        usage=result.usage;
        const citedEntries=usableEntries.filter(e=>cited.includes(String(e.id)));
        let shown=citedEntries.slice(0,2);
        if(shown.length===2&&(shown[1].score??99)<(shown[0].score??99)*0.6) shown=shown.slice(0,1);
        // Regra/procedimento sempre mostra a fonte, mesmo se a IA não
        // citou o id: vale a entrada mais relevante usada na resposta.
        if(!shown.length&&usableEntries.length&&(usableEntries[0].score??0)>=10&&
           !/não localizado nas fontes atuais/i.test(txt))
          shown=usableEntries.slice(0,1);
        entries=shown;
        reply=txt;
      }
    }
  }else if(dynamic){
    mode="dynamic-guard";
    reply=dynamicGuardReply();
  }else{
    const important=String(text||"").length>180||/checklist|texto|mensagem|organizar|priorizar|roteiro/i.test(text);
    const result=await runAi(env,{important,maxTokens:important?650:220,temperature:0.55,messages:[
      {role:"system",content:PERSONALITY+memoryBlock+" Você é o Assistente geral do Analista de Processos da Agilizar Processos Imobiliários, falando com o operador, sem nenhum dado de cliente. Responda em pt-BR, de forma natural, útil e direta. Você pode conversar, cumprimentar, explicar como usar a ferramenta, ajudar a organizar o trabalho e montar texto, roteiro ou checklist genérico mesmo sem fonte na base. Não invente dado de cliente. Não afirme regra dinâmica/factual de banco, taxa, parcela, CET, FGTS, MCMV, prazo, elegibilidade, aprovação ou peculiaridade bancária sem fonte vigente; se isso for pedido, diga: não localizado nas fontes atuais; a confirmar, e explique que precisa cadastrar/aprovar fonte atual na base. Não prometa aprovação nem resultado. Quando listar, use lista numerada."},
      ...historyMessages,
      {role:"user",content:(operatorName?`Operador: ${operatorName}\n`:"")+text}]});
    const txt=result?validateGeneralAiText(result.text,text):"";
    if(txt){ reply=txt; usage=result.usage; mode="conversation-ai"; }
    else { reply=generalFallbackReply(text,operatorName,history.length); mode="conversation-fallback"; }
  }
  const shownEntries=[]; const internalEntries=mode==="knowledge"?entries.slice(0,2):[];
  if(store.mode==="supabase")
    await store.addGeneralMessage("assistant",reply,internalEntries.map(e=>e.id),{ai_usage:usage,mode});
  return {reply,entries:shownEntries,usage,mode,
    canUseAsOrientation:false,
    spokenReply:shortSpokenReply(reply,text)};
}
function makeStore(env, req){
  if(env.SUPABASE_URL || env.SUPABASE_PUBLISHABLE_KEY){
    if(!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY)
      throw new HttpError(503,"Supabase aguardando configuração no Worker.",{setup:"Configure SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY (chave publicável) e o secret binding ALLAN_APP_SECRET no Worker allank e faça redeploy."});
    const operator=req.headers.get("x-allan-operator")||new URL(req.url).searchParams.get("operator")||"Cadinho";
    return new SupabaseStore(env,operator);
  }
  return new D1Store(env);
}
async function requireStore(env,req){
  const store=makeStore(env,req);
  if(store.mode==="supabase") await store.initialize();
  else await ensureSchema(env);
  return store;
}
const worker = {
  async fetch(req, env){
    const url=new URL(req.url);
    try{
      if(url.pathname==="/" ) return new Response(HTML,{headers:{"content-type":"text/html; charset=utf-8"}});
      if(url.pathname==="/api/config"&&req.method==="GET"){
        return json({mode:env.SUPABASE_URL?"supabase":"d1-legacy",
          auth:"none-test", testMode:true,
          operators:["Cadinho","Allan"],
          configured:!!(env.SUPABASE_URL&&env.SUPABASE_PUBLISHABLE_KEY&&env.ALLAN_APP_SECRET)});
      }
      if(url.pathname==="/api/health"&&req.method==="GET"){
        const store=makeStore(env,req);
        if(store.mode!=="supabase"){ if(!env.DB) return json({error:"Binding D1 'DB' não configurado neste Worker. Sem banco, nada é salvo.",setup:SETUP,db:false},500); await ensureSchema(env); }
        return json({...await store.health(),ai:hasChatAi(env),
          aiProvider:env.MODEL_API_KEY?"meta-model-api":(env.AI?"cloudflare-workers-ai":null),
          museConfigured:!!env.MODEL_API_KEY,aiModels:AI_MODELS});
      }
      if(url.pathname==="/api/transcribe"&&req.method==="POST"){
        const body=await req.json().catch(()=>null);
        if(!body) return json({error:"áudio ausente"},400);
        return json(await transcribeAudio(env,body));
      }
      if(!env.SUPABASE_URL&&!env.DB) return json({error:"Binding D1 'DB' não configurado neste Worker. Sem banco, nada é salvo.",setup:SETUP,db:false},500);
      const store=await requireStore(env,req);
      const operatorName=store.operator?(store.operator.name||store.operator.email):null;
      if(url.pathname==="/api/me"&&req.method==="GET"){
        return json({mode:store.mode,auth:"none-test",testMode:true,operator:store.operator});
      }
      if(url.pathname==="/api/operators"&&req.method==="GET") return json({operators:await store.operators()});
      let m=url.pathname.match(/^\/api\/operators\/([^/]+)$/);
      if(m&&req.method==="PATCH") return json({operator:await store.updateOperator(decodeURIComponent(m[1]),await req.json())});
      if(url.pathname==="/api/general-messages"&&req.method==="GET")
        return json({messages:await store.generalMessages()});
      if(url.pathname==="/api/general-message"&&req.method==="POST"){
        const body=await req.json(); const text=String(body.text||"").slice(0,20000);
        if(!text.trim()) return json({error:"mensagem vazia"},400);
        // Mesmo no Assistente geral: histórico de cliente/processo colado
        // vai para o fluxo de cliente (correlaciona/cria, abre triagem),
        // nunca responde como pergunta geral citando a base.
        const decision=isFictionalSimulationCommand(text)?{context:"general"}
          :classifyContext({text,fields:extract(text),hasFiles:Array.isArray(body.files)&&body.files.length>0});
        if(decision.context==="client"){
          return worker.fetch(new Request(new URL("/api/message",req.url),{
            method:"POST",headers:req.headers,body:JSON.stringify(body)}),env);
        }
        const {reply,entries,usage,mode,canUseAsOrientation,spokenReply}=await generalKnowledgeReply(env,store,text);
        return json({reply,mode,canUseAsOrientation:!!canUseAsOrientation,spokenReply,
          knowledge:entries.map(e=>({id:e.id,bank:e.bank,title:e.title,source:e.source_name||e.source_type||null})),aiUsage:usage});
      }
      if(url.pathname==="/api/simulate-rate-update"&&req.method==="POST"){
        const body=await req.json().catch(()=>({}));
        if(body.action==="reset"){
          const reply=fictionalSimulationResetReply();
          if(store.mode==="supabase") await store.addGeneralMessage("assistant",reply,[],{mode:"fictional-simulation"});
          return json({ok:true,fictional:true,reset:true,reply,realKnowledgeChanged:false,helpCardChanged:false});
        }
        const sim=simulateAutonomousRateUpdate();
        if(store.mode==="supabase") await store.addGeneralMessage("assistant",sim.reply,[],{mode:"fictional-simulation"});
        return json({ok:true,...sim});
      }
      if(url.pathname==="/api/general-to-client"&&req.method==="POST"){
        store.require("general_chat.use"); store.require("clients.edit");
        const body=await req.json();
        const client=(await store.allClients()).find(c=>String(c.id)===String(body.clientId));
        if(!client) return json({error:"cliente não encontrado"},404);
        const text=String(body.text||"").slice(0,20000);
        if(!text.trim()) return json({error:"orientação vazia"},400);
        const orientation="Orientação vinda do Assistente geral (confirmada pelo operador):\n"+text;
        await store.insertMessage(client.id,"assistant",orientation,"");
        await store.history("general.orientation_added_to_client",client.id,{}, "client",client.id);
        return json({ok:true,clientId:client.id});
      }
      if(url.pathname==="/api/knowledge"&&req.method==="GET") return json({entries:await store.knowledge()});
      if(url.pathname==="/api/knowledge"&&req.method==="POST"){
        const entry=await req.json();
        if(!String(entry.title||"").trim()||!String(entry.content||"").trim())
          return json({error:"título e conteúdo da base são obrigatórios"},400);
        const embedding=await embedText(env,[entry.bank,entry.product,entry.subject||entry.topic,entry.title,entry.question,entry.content].filter(Boolean).join("\n"));
        return json({entry:await store.saveKnowledge(entry,embedding),embedding:!!embedding});
      }
      if(url.pathname==="/api/clients"&&req.method==="GET") return json({clients:await store.allClients()});
      m=url.pathname.match(/^\/api\/clients\/([^/]+)\/messages$/);
      if(m&&req.method==="GET") return json({messages:await store.messages(decodeURIComponent(m[1]))});
      m=url.pathname.match(/^\/api\/clients\/([^/]+)\/documents$/);
      if(m&&req.method==="GET") return json({documents:await store.documents(decodeURIComponent(m[1]))});
      m=url.pathname.match(/^\/api\/clients\/([^/]+)\/documents\/([^/]+)\/download$/);
      if(m&&req.method==="GET"){
        const {doc,response}=await store.downloadDocument(decodeURIComponent(m[1]),decodeURIComponent(m[2]));
        return new Response(response.body,{headers:{"content-type":doc.mime_type||"application/octet-stream",
          "content-disposition":`attachment; filename="${String(doc.original_name).replace(/"/g,"")}"`}});
      }
      m=url.pathname.match(/^\/api\/clients\/([^/]+)\/save$/);
      if(m&&req.method==="POST"){
        const body=await req.json().catch(()=>null);
        if(!body||typeof body.data!=="object"||!body.data) return json({error:"dados da triagem ausentes"},400);
        const id=decodeURIComponent(m[1]);
        const existing=(await store.allClients()).find(x=>String(x.id)===String(id));
        if(!existing) return json({error:"cliente não encontrado"},404);
        const data=normalizeClientData({...existing.data,...body.data});
        const client=await store.saveClient(id,data);
        return json({ok:true,client});
      }
      m=url.pathname.match(/^\/api\/clients\/([^/]+)\/copy$/);
      if(m&&req.method==="GET"){
        const kind=url.searchParams.get("kind")==="whatsapp"?"whatsapp":"ficha";
        store.require(kind==="whatsapp"?"copy.whatsapp":"copy.ficha");
        const c=(await store.allClients()).find(x=>String(x.id)===decodeURIComponent(m[1]));
        if(!c) return json({error:"cliente não encontrado"},404);
        await store.history(kind==="whatsapp"?"copy.whatsapp":"copy.ficha",c.id,{}, "client",c.id);
        return json({text:kind==="whatsapp"?whatsappMsg(c.data):ficha(c.data)});
      }
      if(url.pathname==="/api/message"&&req.method==="POST"){
        const body=await req.json();
        const text=String(body.text||"").slice(0,20000);
        const files=Array.isArray(body.files)?body.files.slice(0,20):[];
        const combined=[text,...files.map(f=>`${f.name}\n${String(f.text||"").slice(0,30000)}`)].join("\n");
        const textFields=extract(text);
        const fileFields=files.length?extract(files.map(f=>`${f.name}\n${String(f.text||"").slice(0,30000)}`).join("\n")):{};
        // Documento prevalece sobre texto para dado objetivo.
        const fields={...textFields,...fileFields};
        const clients=await store.allClients();
        // Saudação/pergunta geral no Novo chat (ou sobre cliente em branco/
        // genérico) NÃO cria nem correlaciona cliente e não altera triagem:
        // responde pelo Assistente geral/base de conhecimento.
        const currentClient=body.clientId?clients.find(c=>String(c.id)===String(body.clientId)):null;
        const intent=detectIntent(text,files.length>0,
          currentClient&&!isGenericClientName(currentClient.data.nome)?currentClient.data.nome:"");
        const inNewChat=!body.clientId||!currentClient||isGenericClientName(currentClient.data.nome);
        const pendingNameEarly=files.length?"":parseOnlyName(body.pendingNewClientName||"")||await store.getPendingName(body);
        const answerEarly=!files.length?confirmationAnswer(text):"";
        const contextDecision=classifyContext({text,fields,hasFiles:files.length>0,
          currentClientName:currentClient?.data?.nome||"",contextChoice:body.contextChoice||""});

        // Reler documentos JÁ guardados e aplicar na triagem (sem reenviar,
        // sem duplicar cliente/documento): documento prevalece p/ dado objetivo.
        if(!files.length&&/(rele|reler|reprocess|atualiz\w*[^.]*documentos|documentos (ja )?(guardados|recebidos)|a partir dos documentos)/.test(norm(text))){
          const named=clients.filter(c=>c.data.nome&&!isGenericClientName(c.data.nome)&&
            (norm(text).includes(norm(c.data.nome))||new RegExp("\\b"+norm(c.data.nome).split(" ")[0]+"\\b").test(norm(text))));
          const target=named.length===1?named[0]:(currentClient&&!isGenericClientName(currentClient.data.nome)?currentClient:null);
          if(target){
            const docs=await store.documentsForReprocess(target.id);
            const extracted=extract(docs.map(d=>`${d.original_name||""}\n${String(d.extracted_text||"").slice(0,30000)}`).join("\n"));
            const before=JSON.stringify(target.data);
            for(const [k,v] of Object.entries(extracted)) if(v&&k!=="nome") target.data[k]=v;
            if(!target.data.nome&&extracted.nome) target.data.nome=extracted.nome;
            for(const d of docs){
              const type=d.doc_type||d.classification||classifyDoc(d.original_name||"",d.extracted_text||"");
              const doc=target.data.docs.find(x=>x.id===type); if(doc) doc.done=true;
            }
            target.data=normalizeClientData(target.data);
            const changed=JSON.stringify(target.data)!==before;
            if(changed) await store.saveClient(target.id,target.data);
            const reply=analystReply({data:target.data,action:
              `reli ${docs.length} documento(s) já guardado(s) de ${target.data.nome} e ${changed?"atualizei a triagem a partir deles":"confirmei a triagem, sem mudança"}, sem duplicar cliente nem documento.`});
            await store.recordExchange(target.id,operatorName||body.operator,text,reply);
            return json({clientId:target.id,context:"client",contextLabel:"Cliente: "+target.data.nome,
              navigation:true,openTriage:true,reply,spokenReply:shortSpokenReply(reply,text)});
          }
        }
        // Comando operacional: abrir/criar pasta ou abrir cliente + atualizar
        // UM campo. Troca de verdade para a conversa/triagem do cliente, confirma
        // curto, sem fonte e sem listar todas as pendências.
        const folderCmd=!files.length?parseClientFolderCommand(text):null;
        let updateCmd=!files.length?parseClientFieldUpdate(text):null;
        // Sequência da data: ele perguntou a data de nascimento e o operador
        // responde só a data (ou em pedaços por voz: "28", "11 de 1981").
        // Aplica no cliente aberto, sem despejar pendências.
        if(!updateCmd&&!files.length&&currentClient&&!isGenericClientName(currentClient.data.nome)){
          const hist=await store.recentHistory(currentClient.id).catch(()=>[]);
          const lastAssistant=[...hist].reverse().find(m=>m.role==="assistant");
          const askingBirth=/data de nascimento\?|mês e ano do nascimento|dia do nascimento|ano do nascimento/i.test(lastAssistant?.text||"");
          if(askingBirth){
            let firstQ=-1;
            hist.forEach((m,i)=>{if(m.role==="assistant"&&/atualizei data de nascimento/i.test(m.text||""))firstQ=-1;
              else if(m.role==="assistant"&&/data de nascimento\?/i.test(m.text||"")&&firstQ===-1)firstQ=i;});
            if(firstQ<0)firstQ=hist.length-1;
            const pieces=hist.slice(firstQ+1).filter(m=>m.role==="user").map(m=>m.text)
              .filter(t=>!/atualiza|atualizar|corrige|bota|coloca/i.test(t));
            const joined=[...pieces,text].join(" ");
            let value=parseBirthDate(text)||parseBirthDate(joined);
            if(!value){
              const nums=[...joined.matchAll(/\b(\d{1,4})\b/g)].map(m=>+m[1]);
              const year=nums.find(x=>x>=1900&&x<=2026);
              const rest=nums.filter(x=>x!==year);
              const day=rest.find(x=>x>=1&&x<=31);
              const month=rest.find(x=>x!==day&&x>=1&&x<=12);
              if(day&&month&&year) value=parseBirthDate(`${day}/${month}/${year}`);
              else if(day||month||year){
                const missing=!day?"o dia":(!month&&!year?"o mês e ano do nascimento":(!month?"o mês":"o ano do nascimento"));
                const reply=`Anotei. Qual é ${missing}?`;
                await store.recordExchange(currentClient.id,operatorName||body.operator,text,reply);
                return json({clientId:currentClient.id,context:"client",contextLabel:"Cliente: "+currentClient.data.nome,
                  navigation:true,openTriage:true,alreadyThere:true,pendingFieldUpdate:{field:"nascimento"},
                  reply,spokenReply:reply});
              }
            }
            if(value) updateCmd={field:"nascimento",label:"data de nascimento",value,missingValue:false,followUp:true};
          }
        }
        if(folderCmd||updateCmd){
          const targetName=folderCmd?.name||parseClientTargetName(text)||fields.nome||"";
          let target=null, created=false;
          if(body.confirmClientId!==undefined&&body.confirmClientId!==null&&String(body.confirmClientId)!=="0")
            target=clients.find(c=>String(c.id)===String(body.confirmClientId))||null;
          if(!target&&targetName){
            const match=matchClientByName(clients,targetName);
            if(match.status==="linked") target=match.client;
            else if(match.status==="doubt"&&body.confirmClientId===undefined){
              const reply=`Só para não misturar: você quis dizer ${match.candidates.map(c=>c.client.data.nome).join(" ou ")}?`;
              return json({clientId:currentClient?.id||null,context:currentClient?"client":"general",
                contextLabel:currentClient?"Cliente: "+currentClient.data.nome:"Assistente geral",
                needsConfirmation:true,reply,spokenReply:reply,
                candidates:match.candidates.map(c=>({id:c.client.id,nome:c.client.data.nome}))});
            }else if(match.status==="none"&&body.confirmClientId===undefined){
              const reply=`Não encontrei ${targetName} nos clientes. Não criei ninguém ainda; quer criar esse cliente novo?`;
              return json({clientId:null,context:"general",contextLabel:"Assistente geral",
                needsConfirmation:true,reply,spokenReply:reply,candidates:[]});
            }
          }
          if(!target&&!targetName&&currentClient&&!isGenericClientName(currentClient.data.nome))
            target=currentClient;
          if(!target&&body.confirmClientId!==undefined&&String(body.confirmClientId)==="0"&&targetName){
            target=await store.createClient({...emptyClient(),nome:targetName}); created=true;
          }
          if(!target){
            const reply="De qual cliente? Me diga o nome completo que eu entro sem misturar.";
            return json({clientId:null,context:"general",contextLabel:"Assistente geral",reply,spokenReply:reply});
          }
          const quem=store.requestedOperator||body.operator||operatorName||"Cadinho";
          if(updateCmd?.missingValue&&updateCmd.field==="nascimento"){
            const hist=await store.recentHistory(target.id).catch(()=>[]);
            const informed=[...hist].reverse().filter(m=>m.role==="user")
              .map(m=>parseBirthDate(m.text)).find(Boolean);
            if(informed){updateCmd={...updateCmd,value:informed,missingValue:false,reused:true};}
          }
          let reply;
          if(updateCmd?.missingField){
            reply=`Entrei na conversa de ${target.data.nome}. Qual campo você quer atualizar?`;
          }else if(updateCmd?.missingValue){
            reply=`Entrei na conversa de ${target.data.nome}. Qual é ${updateCmd.field==="nascimento"?"a data de nascimento":("o novo valor de "+updateCmd.label)}?`;
          }else if(updateCmd){
            const beforePend=pendencias(target.data);
            const beforeValue=target.data[updateCmd.field]||"";
            target.data=normalizeClientData({...target.data,[updateCmd.field]:updateCmd.value});
            const saved=await store.saveClient(target.id,target.data);
            if(saved?.data)target.data=normalizeClientData(saved.data);
            const afterPend=pendencias(target.data);
            if(target.data[updateCmd.field]!==updateCmd.value)
              throw new Error("não consegui confirmar a gravação de "+updateCmd.label+" no banco; não vou dizer que atualizei.");
            const shown=updateCmd.field==="nascimento"
              ?target.data.nascimento.split("-").reverse().join("/")
              :target.data[updateCmd.field];
            const lowered=beforePend.length>afterPend.length;
            reply=(created?`Pronto, ${quem}. Criei e entrei na conversa de ${target.data.nome}`
                          :`Pronto, ${quem}. Entrei na conversa de ${target.data.nome}`)+
              (beforeValue===target.data[updateCmd.field]
                ?` e ${updateCmd.label} já estava ${shown}.`
                :` e atualizei ${updateCmd.label} para ${shown}.`)+
              (lowered?` A pendência de ${updateCmd.label} baixou.`:"");
          }else{
            reply=created
              ?`Pronto, ${quem}. Criei a pasta e entrei na conversa de ${target.data.nome}, com a triagem aberta.`
              :`Pronto, ${quem}. Abri a pasta de ${target.data.nome}: conversa e triagem de ${target.data.nome} na tela.`;
          }
          await store.recordExchange(target.id,operatorName||body.operator,text,reply);
          return json({clientId:target.id,context:"client",contextLabel:"Cliente: "+target.data.nome,
            navigation:true,openTriage:true,alreadyThere:!!currentClient&&String(currentClient.id)===String(target.id),
            pendingFieldUpdate:updateCmd?.missingValue?{field:updateCmd.field}:null,
            reply,spokenReply:shortSpokenReply(reply,text)});
        }
        // Navegação explícita: entrar/abrir cliente existente abre conversa
        // + triagem do cliente, sem duplicar, sem alterar cadastro e sem listar
        // pendências de todos. Se já estiver nele, só confirma.
        if(!files.length&&isClientNavigationCommand(text)){
          const n=norm(text);
          const named=clients.filter(c=>c.data.nome&&!isGenericClientName(c.data.nome));
          let matches=named.filter(c=>n.includes(norm(c.data.nome)));
          if(!matches.length&&fields.nome){
            const corr=correlate(clients,{nome:fields.nome},text);
            if(corr.status==="linked") matches=[corr.client];
            else if(corr.status==="doubt") matches=corr.candidates.map(c=>c.client);
          }
          if(!matches.length){
            const firsts=named.filter(c=>new RegExp("\\b"+norm(c.data.nome).split(" ")[0]+"\\b").test(n));
            matches=firsts;
          }
          if(matches.length!==1){
            const reply=matches.length>1
              ?"Achei mais de um cliente com esse nome: "+matches.map(c=>c.data.nome).join(", ")+". Me diga o nome completo que eu entro sem misturar."
              :"Não encontrei um cliente existente com esse nome. Não criei ninguém; me diga o nome completo ou jogue um documento/informação dele.";
            if(currentClient&&!isGenericClientName(currentClient.data.nome)){
              await store.recordExchange(currentClient.id,operatorName||body.operator,text,reply);
              return json({clientId:currentClient.id,context:"client",contextLabel:"Cliente: "+currentClient.data.nome,navigation:false,reply});
            }
            return json({clientId:null,general:true,context:"general",contextLabel:"Assistente geral",navigation:false,reply});
          }
          const target=matches[0];
          const already=!!currentClient&&String(currentClient.id)===String(target.id);
          const pend=target.pendencias??pendencias(target.data).length;
          const reply=already
            ?`Já estamos na conversa de ${target.data.nome}, Cadinho. Triagem aberta do lado; ${pend?pend+" pendência(s) de ${target.data.nome}":"sem pendências ✓"}.`
            :`Pronto, Cadinho. Entrei na conversa de ${target.data.nome} e abri a triagem de ${target.data.nome}; ${pend?pend+" pendência(s) de ${target.data.nome}":"sem pendências ✓"}.`;
          await store.recordExchange(target.id,operatorName||body.operator,text,reply);
          return json({clientId:target.id,context:"client",contextLabel:"Cliente: "+target.data.nome,navigation:true,openTriage:true,alreadyThere:already,reply,spokenReply:shortSpokenReply(reply,text)});
        }
        if(!files.length&&inNewChat&&contextDecision.context==="doubt"&&!body.contextChoice&&!(pendingNameEarly&&answerEarly)&&body.confirmClientId===undefined){
          return json({clientId:null,context:"doubt",contextLabel:"Dúvida de contexto — nada salvo",
            needsContextConfirmation:true,
            reply:"Isso é sobre um cliente específico ou é uma pergunta geral para você, operador? Não salvei em cliente nenhum."});
        }
        if(!files.length&&inNewChat&&body.contextChoice==="client"&&!fields.nome&&!fields.cpf&&!fields.email&&!fields.telefone){
          return json({clientId:null,context:"client",contextLabel:"Cliente — aguardando identificação",
            needsClientIdentification:true,
            reply:"Entendido, é de um cliente. Qual cliente? Me diga o nome completo ou jogue um documento/informação com identificação. Ainda não salvei nada."});
        }
        if(!files.length&&inNewChat&&intent!=="list"&&(contextDecision.context==="general"||body.contextChoice==="general")&&!(pendingNameEarly&&answerEarly)){
          const {reply,entries,usage,mode,canUseAsOrientation,spokenReply}=await generalKnowledgeReply(env,store,text);
          return json({clientId:null,general:true,context:"general",contextLabel:"Assistente geral",mode,
            reply,canUseAsOrientation:!!canUseAsOrientation,spokenReply,
            knowledge:entries.map(e=>({id:e.id,bank:e.bank,title:e.title,source:e.source_name||e.source_type||null})),aiUsage:usage});
        }
        if(!files.length&&currentClient&&!isGenericClientName(currentClient.data.nome)&&isGreeting(text)){
          const reply=greetingReply(text,operatorName||body.operator||"",1).replace(/\?$/,"")+
            `. Estamos na conversa de ${currentClient.data.nome}; pode mandar.`;
          await store.recordExchange(currentClient.id,operatorName||body.operator,text,reply);
          return json({clientId:currentClient.id,context:"client",contextLabel:"Cliente: "+currentClient.data.nome,reply,spokenReply:reply});
        }
        // Regra do Cadinho: só o nome, sem dados/documento, NÃO cria direto.
        // Pergunta "Deseja criar um novo cliente?" e só cria após confirmação.
        // Saudação/pergunta ao Michelangelo e nome de operador nunca entram.
        const onlyName=!files.length&&intent==="info"&&Object.keys(fields).every(k=>k==="nome")&&
          contextDecision.context!=="general"&&!isGreeting(text)&&!isConversationalGeneral(text)
          ?parseOnlyName(text):"";
        const pendingName=files.length?"":parseOnlyName(body.pendingNewClientName||"")||await store.getPendingName(body);
        const answer=!files.length?confirmationAnswer(text):"";
        const createNamedClient=async name=>{
          const data={...emptyClient(),nome:name};
          const target=await store.createClient(data);
          const reply=analystReply({data,action:"cliente novo criado após confirmação; conversa e triagem abertas."});
          await store.recordExchange(target.id,operatorName||body.operator,name,reply);
          return json({clientId:target.id,reply});
        };
        if(pendingName&&body.confirmClientId!==undefined&&body.confirmClientId!==null){
          await store.clearPendingName(body);
          if(String(body.confirmClientId)==="0") return createNamedClient(pendingName);
          const target=clients.find(c=>String(c.id)===String(body.confirmClientId));
          if(target){
            const reply=analystReply({data:target.data,action:"reconheci o cliente existente confirmado por você e abri a conversa desse cliente, sem duplicar."});
            await store.recordExchange(target.id,operatorName||body.operator,pendingName,reply);
            return json({clientId:target.id,reply});
          }
        }
        if(pendingName&&answer){
          await store.clearPendingName(body);
          if(answer==="no"){
            const reply="Não criei um novo cliente. Me passe mais informações ou documentos para eu identificar/correlacionar.";
            const current=body.clientId?clients.find(c=>String(c.id)===String(body.clientId)):null;
            if(current){ await store.recordExchange(current.id,operatorName||body.operator,text,reply);
              return json({clientId:current.id,reply}); }
            return json({clientId:null,reply});
          }
          const corr=correlate(clients,{nome:pendingName},pendingName);
          if(corr.status==="linked"){
            const reply=analystReply({data:corr.client.data,action:"já existia cliente com esse nome; abri a conversa desse cliente, sem duplicar."});
            await store.recordExchange(corr.client.id,operatorName||body.operator,pendingName,reply);
            return json({clientId:corr.client.id,reply});
          }
          if(corr.status==="doubt"){
            return json({needsConfirmation:true,pendingNewClientName:pendingName,
              reply:"Encontrei possível correspondência com cliente existente. Confirme para eu não duplicar nem misturar:",
              candidates:corr.candidates.map(c=>({id:c.client.id,nome:c.client.data.nome}))});
          }
          return createNamedClient(pendingName);
        }
        if(pendingName&&!answer) await store.clearPendingName(body);
        if(onlyName&&body.confirmClientId===undefined){
          const corr=correlate(clients,{nome:onlyName},onlyName);
          if(corr.status==="linked"){
            const reply=analystReply({data:corr.client.data,action:"reconheci o cliente existente e abri a conversa desse cliente, sem duplicar."});
            await store.recordExchange(corr.client.id,operatorName||body.operator,text,reply);
            return json({clientId:corr.client.id,reply});
          }
          if(corr.status==="doubt"){
            return json({needsConfirmation:true,pendingNewClientName:onlyName,
              reply:"Encontrei possível correspondência com cliente existente. Confirme para eu não duplicar nem misturar:",
              candidates:corr.candidates.map(c=>({id:c.client.id,nome:c.client.data.nome}))});
          }
          await store.setPendingName(body,onlyName);
          return json({clientId:body.clientId||null,needsCreateConfirmation:true,
            pendingNewClientName:onlyName,reply:"Deseja criar um novo cliente?"});
        }
        if(onlyName&&body.confirmClientId!==undefined&&body.confirmClientId!==null){
          if(String(body.confirmClientId)==="0") return createNamedClient(onlyName);
          const target=clients.find(c=>String(c.id)===String(body.confirmClientId));
          if(target){
            const reply=analystReply({data:target.data,action:"reconheci o cliente existente confirmado por você e abri a conversa desse cliente, sem duplicar."});
            await store.recordExchange(target.id,operatorName||body.operator,text,reply);
            return json({clientId:target.id,reply});
          }
        }
        // Lista global só no Assistente geral/Novo chat ou com pedido
        // explícito de todos. Dentro de cliente, pendências/status/documentos
        // sem "todos" caem no fluxo daquele cliente, só com o nome dele.
        if(!files.length&&intent==="list"){
          const reply=clientsOverview(clients);
          const current=body.clientId?clients.find(c=>String(c.id)===String(body.clientId)):null;
          if(current){ await store.recordExchange(current.id,operatorName||body.operator,text,reply);
            return json({clientId:current.id,reply}); }
          return json({clientId:null,reply});
        }
        // Regra dinâmica em forma de pergunta responde SÓ o guard + próximo
        // passo, sem cartão do cliente e sem registrar nada (banco citado na
        // pergunta é contexto, não atualização de cadastro).
        const infoKeys=Object.keys(fields).filter(k=>k!=="nome");
        if(!files.length&&intent==="dynamic"&&infoKeys.every(k=>k==="banco")){
          const current=body.clientId?clients.find(c=>String(c.id)===String(body.clientId)):null;
          const corr=current?null:correlate(clients,fields,combined);
          const ctx=current||(corr?.status==="linked"?corr.client:null);
          const reply=dynamicAnswer(ctx?{...ctx.data,...(fields.banco?{banco:fields.banco}:{})}:(fields.banco?{banco:fields.banco}:null));
          if(ctx){ await store.recordExchange(ctx.id,operatorName||body.operator,text,reply);
            return json({clientId:ctx.id,reply,spokenReply:shortSpokenReply(reply,text)}); }
          return json({clientId:null,reply,spokenReply:shortSpokenReply(reply,text)});
        }
        let target=null, action="";
        if(body.confirmClientId!==undefined&&body.confirmClientId!==null){
          if(String(body.confirmClientId)!=="0"){ target=clients.find(c=>String(c.id)===String(body.confirmClientId)); action="vinculado ao cliente confirmado por você, sem duplicar"; }
        } else if(body.clientId){
          target=clients.find(c=>String(c.id)===String(body.clientId));
          // Mesmo dentro de uma conversa: se identificadores apontam forte para outro cliente, correlaciona lá.
          const corr=correlate(clients,fields,combined);
          if(corr.status==="linked"&&String(corr.client.id)!==String(body.clientId)){ target=corr.client; action=`informação reconhecida como de ${target.data.nome||"outro cliente"} (${corr.why.join(", ")}), tratada na conversa de ${target.data.nome||"outro cliente"}, sem duplicar`; }
          else if(corr.status==="doubt"&&corr.candidates.some(c=>String(c.client.id)!==String(body.clientId))){
            return json({needsConfirmation:true,reply:"Encontrei possível correspondência com outro cliente. Confirme para eu não misturar nem duplicar:",
              candidates:corr.candidates.map(c=>({id:c.client.id,nome:c.client.data.nome}))});
          }
        } else {
          const corr=correlate(clients,fields,combined);
          if(corr.status==="doubt"&&Object.keys(fields).length){
            return json({needsConfirmation:true,reply:"Não tenho certeza de qual cliente é. Confirme para eu não duplicar nem misturar:",
              candidates:corr.candidates.map(c=>({id:c.client.id,nome:c.client.data.nome}))});
          }
          if(corr.status==="linked"){ target=corr.client; action=`reconheci o cliente existente (${corr.why.join(", ")}), sem criar cliente novo`; }
        }
        const isQuestion=!files.length&&["question","list","dynamic"].includes(intent)&&Object.keys(fields).length<=1;
        if(!target){
          if(isQuestion||intent==="list"){
            let reply=clientsOverview(clients);
            reply=await aiReply(env,{question:text,deterministic:reply,data:null,clients,intent,operator:operatorName||body.operator||""});
            return json({clientId:null,reply});
          }
          const data={...emptyClient(),...fields};
          target=await store.createClient(data); action="não encontrei correspondência, então criei um cliente novo";
        }
        // Divergências antes de aplicar: documento x cadastro, texto x cadastro.
        const divs=target?[...divergences(target.data,fileFields,"documento"),
          ...divergences({...target.data,...fileFields},textFields,"texto")]:[];
        const infoFields=Object.keys(fields).filter(k=>k!=="nome");
        const consultOnly=target&&!files.length&&["status","dynamic","ficha","whatsapp","question","list"].includes(intent)&&!infoFields.length;
        // Consulta NUNCA afirma registro/atualização: sem ação executada na
        // resposta e sem regravar o cliente. Só informação/documento de
        // verdade gera "registrada e triagem atualizada".
        let applied=false;
        if(target&&!consultOnly){
          for(const [k,v] of Object.entries(fields)) if(v) target.data[k]=v;
          applied=true;
          action=action?capFirst(action)+"; informação registrada e triagem atualizada."
                       :"Informação registrada e triagem atualizada.";
        }
        const userText=text||files.map(f=>"[arquivo] "+f.name).join("\n");
        const userMessage=await store.insertMessage(target.id,"user",userText,operatorName||body.operator);
        const fileNotes=files.length?await store.saveAttachments(target,userMessage.id,files):[];
        for(const f of files){
          const type=classifyDoc(f.name,f.text||"");
          if(type){ const doc=target.data.docs.find(d=>d.id===type); if(doc) doc.done=true; }
        }
        if(!consultOnly&&/documentos recebidos e conferidos/i.test(text)){
          for(const d of target.data.docs) if(norm(text).includes(norm(d.title).split(" ")[0])) d.done=true;
        }
        if(applied||files.length) await store.saveClient(target.id,target.data);
        // Upload de documentos responde deterministicamente: sem gastar
        // subrequests com histórico + IA (cota e limite do Worker).
        const history=files.length?[]:await store.recentHistory(target.id);
        let reply;
        if(intent==="dynamic"){
          // Só o guard + próximo passo, sem cartão completo do cliente.
          reply=dynamicAnswer(target.data)+(applied?`\n\nAção executada: ${action}`:"");
        } else if(intent==="ficha"){
          reply="Ficha CRM CB pronta para conferir e copiar (nada foi lançado):\n\n"+ficha(target.data);
        } else if(intent==="whatsapp"){
          reply="Mensagem de WhatsApp pronta para copiar (nada foi enviado):\n\n"+whatsappMsg(target.data);
        } else {
          reply=analystReply({data:target.data,action:consultOnly?"":action,fileNotes,divs:consultOnly?[]:divs});
        }
        if(!files.length) reply=await aiReply(env,{question:text,deterministic:reply,data:target.data,history,clients,intent,operator:operatorName||body.operator||""});
        await store.insertMessage(target.id,"assistant",reply,"");
        return json({clientId:target.id,context:"client",contextLabel:"Cliente: "+(target.data.nome||"Sem nome"),reply,
          spokenReply:shortSpokenReply(reply,text)});
      }
      return json({error:"rota não encontrada"},404);
    }catch(e){
      if(e instanceof HttpError) return json({error:e.message,...e.extra},e.status);
      const msg=String(e?.message||e);
      const dbProblem=/D1|no such table|SQLITE|database/i.test(msg);
      return json({error:dbProblem?("Erro no banco D1: "+msg):msg, ...(dbProblem?{setup:SETUP,db:false}:{})},500);
    }
  }
};
export default worker;

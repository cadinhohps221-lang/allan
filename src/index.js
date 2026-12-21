import { HTML } from "./ui.js";
import { emptyClient, extract, classifyDoc, pendencias, progress, correlate, ficha, whatsappMsg, norm, normalizeClientData, detectIntent, dynamicAnswer, analystReply, clientsOverview, divergences, validateAiText, phaseOf, okItems, nextQuestion, parseOnlyName, confirmationAnswer } from "./logic.js";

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
async function allClients(env){
  let {results} = await env.DB.prepare("SELECT id,data FROM clients ORDER BY updated_at DESC,id DESC").all();
  if(!results.length){
    const marina={...emptyClient(),nome:"Marina Exemplo da Silva",origem:"Indicação de corretor",estadoCivil:"Casado(a)",
      composicaoRenda:"Só o 1º proponente",conjugeRenda:"Não",renda:"11000",tipoRenda:"CLT",cidade:"Recife/PE",
      valorImovel:"500000",entrada:"150000",prazo:"360",isExample:true,
      observacoes:"Cliente fictícia de teste. Chegou pelo WhatsApp, indicação de corretor."};
    await env.DB.prepare("INSERT INTO clients(data) VALUES(?)").bind(JSON.stringify(marina)).run();
    ({results} = await env.DB.prepare("SELECT id,data FROM clients ORDER BY id DESC").all());
  }
  return results.map(r=>{const data=normalizeClientData(JSON.parse(r.data));
    return {id:r.id,data,progress:progress(data),pendencias:pendencias(data).length,pendenciasList:pendencias(data)};});
}
async function saveClient(env,id,data){
  await env.DB.prepare("UPDATE clients SET data=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(JSON.stringify(data),id).run();
}
const AI_SYSTEM = [
 "Você é o Analista de Processos da Agilizar Processos Imobiliários, analista completo de processos de financiamento imobiliário. Responda em pt-BR, direto e curto (no máximo 5 linhas).",
 "A triagem determinística fornecida é a fonte de verdade: nunca contradiga, nunca sobrescreva campo, nunca invente dado, nome, valor, taxa, parcela, percentual, prazo aprovado, FGTS, MCMV, enquadramento ou regra de banco.",
 "Regra dinâmica só com fonte vigente (Help Card atual, módulo do banco, normativo, tela ou retorno oficial). Sem fonte acessível aqui, diga: não localizado nas fontes atuais; a confirmar. Não prometa aprovação, taxa, prazo, contrato, registro ou liberação. Simulação não é aprovação.",
 "Identifique cliente, origem, banco pretendido e fase pelo contexto; não faça o analista repetir informação já disponível. Pergunte só o necessário para destravar, uma pergunta por vez.",
 "Distinga fato conferido em documento de dado apenas relatado. Aponte divergência entre documento e texto quando ela estiver no contexto.",
 "Não repita a lista de pendências nem a ficha: elas já vão na resposta. Sua parte é só a leitura do analista: o que a situação significa e qual o próximo passo prático.",
 "Quando listar itens, use lista numerada. Não misture clientes.",
].join("\n");
async function aiReply(env, {question, deterministic, data, history=[], clients=[], intent}){
  // Intenções em que a resposta determinística já é completa e segura:
  // IA não entra (não pode inventar regra nem estragar ficha/mensagem copiável).
  if(!env.AI||["dynamic","ficha","whatsapp","list"].includes(intent)) return deterministic;
  const context={
    cliente:data?{...data,docs:(data.docs||[]).map(d=>({documento:d.title,recebido:d.done}))}:null,
    fase:data?phaseOf(data):undefined,
    percentual:data?progress(data):undefined,
    jaEstaOk:data?okItems(data):undefined,
    pendencias:data?pendencias(data):undefined,
    perguntaParaDestravar:data?nextQuestion(data):undefined,
    clientes:clients.map(c=>({nome:c.data.nome,percentual:c.progress,pendencias:c.pendencias,banco:c.data.banco||"a definir"})),
    historicoRecente:history.slice(-10).map(m=>({de:m.role==="user"?"equipe":"analista",texto:String(m.text||"").slice(0,600)})),
  };
  const messages=[
    {role:"system",content:AI_SYSTEM},
    {role:"user",content:`Mensagem da equipe: ${question||"(documentos anexados)"}\n\nContexto completo (fonte de verdade):\n${JSON.stringify(context)}\n\nResposta determinística já montada (não repita):\n${deterministic.slice(0,3000)}\n\nEscreva só a leitura do analista, curta, sem inventar nada.`}];
  for(const model of ["@cf/meta/llama-3.3-70b-instruct-fp8-fast","@cf/meta/llama-3.1-8b-instruct"]){
    try{
      const r=await env.AI.run(model,{messages,max_tokens:350,temperature:0.2});
      const txt=validateAiText(r.response||"",data);
      if(txt) return deterministic+"\n\nLeitura do analista:\n"+txt;
      return deterministic; // IA inventou/prometeu: descarta, fica o determinístico
    }catch{ /* tenta o próximo modelo; sem IA, fallback determinístico */ }
  }
  return deterministic;
}
async function recordExchange(env, clientId, operator, userText, reply){
  await env.DB.prepare("INSERT INTO messages(client_id,role,operator,text) VALUES(?,?,?,?)")
    .bind(clientId,"user",String(operator||""),userText).run();
  await env.DB.prepare("INSERT INTO messages(client_id,role,operator,text) VALUES(?,?,?,?)")
    .bind(clientId,"assistant","",reply).run();
}
const pendingKey=body=>String(body.sessionId||body.operator||"default").slice(0,120);
async function getPendingName(env,body){
  const fromBody=parseOnlyName(body.pendingNewClientName||"");
  if(fromBody) return fromBody;
  const {results}=await env.DB.prepare("SELECT name FROM pending_client_creations WHERE session_key=?").bind(pendingKey(body)).all();
  return results[0]?.name||"";
}
async function setPendingName(env,body,name){
  await env.DB.prepare("INSERT INTO pending_client_creations(session_key,name) VALUES(?,?) ON CONFLICT(session_key) DO UPDATE SET name=excluded.name,created_at=CURRENT_TIMESTAMP")
    .bind(pendingKey(body),name).run();
}
async function clearPendingName(env,body){
  await env.DB.prepare("DELETE FROM pending_client_creations WHERE session_key=?").bind(pendingKey(body)).run();
}
async function recentHistory(env, clientId){
  if(!clientId) return [];
  const {results}=await env.DB.prepare("SELECT role,operator,text,created_at FROM messages WHERE client_id=? ORDER BY id DESC LIMIT 12").bind(clientId).all();
  return [...results].reverse();
}
export default {
  async fetch(req, env){
    const url=new URL(req.url);
    try{
      if(url.pathname==="/" ) return new Response(HTML,{headers:{"content-type":"text/html; charset=utf-8"}});
      if(!env.DB) return json({error:"Binding D1 'DB' não configurado neste Worker. Sem banco, nada é salvo.",setup:SETUP,db:false},500);
      await ensureSchema(env);
      if(url.pathname==="/api/health"&&req.method==="GET"){
        const {results}=await env.DB.prepare("SELECT COUNT(*) AS n FROM clients").all();
        return json({ok:true,db:true,ai:!!env.AI,clients:results[0]?.n??0});
      }
      if(url.pathname==="/api/clients"&&req.method==="GET") return json({clients:await allClients(env)});
      let m=url.pathname.match(/^\/api\/clients\/(\d+)\/messages$/);
      if(m&&req.method==="GET"){
        const {results}=await env.DB.prepare("SELECT id,role,operator,text,created_at FROM messages WHERE client_id=? ORDER BY id").bind(+m[1]).all();
        return json({messages:results});
      }
      m=url.pathname.match(/^\/api\/clients\/(\d+)\/save$/);
      if(m&&req.method==="POST"){
        const body=await req.json().catch(()=>null);
        if(!body||typeof body.data!=="object"||!body.data) return json({error:"dados da triagem ausentes"},400);
        const existing=(await allClients(env)).find(x=>x.id===+m[1]);
        if(!existing) return json({error:"cliente não encontrado"},404);
        const data=normalizeClientData({...existing.data,...body.data});
        await saveClient(env,+m[1],data);
        const pend=pendencias(data);
        return json({ok:true,client:{id:+m[1],data,progress:progress(data),pendencias:pend.length,pendenciasList:pend}});
      }
      m=url.pathname.match(/^\/api\/clients\/(\d+)\/copy$/);
      if(m&&req.method==="GET"){
        const c=(await allClients(env)).find(x=>x.id===+m[1]); if(!c) return json({error:"cliente não encontrado"},404);
        return json({text:url.searchParams.get("kind")==="whatsapp"?whatsappMsg(c.data):ficha(c.data)});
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
        const intent=detectIntent(text,files.length>0);
        const clients=await allClients(env);
        // Regra do Cadinho: só o nome, sem dados/documento, NÃO cria direto.
        // Pergunta "Deseja criar um novo cliente?" e só cria após confirmação.
        const onlyName=!files.length&&intent==="info"&&Object.keys(fields).every(k=>k==="nome")
          ?parseOnlyName(text):"";
        const pendingName=await getPendingName(env,body);
        const answer=!files.length?confirmationAnswer(text):"";
        const createNamedClient=async name=>{
          const data={...emptyClient(),nome:name};
          const r=await env.DB.prepare("INSERT INTO clients(data) VALUES(?)").bind(JSON.stringify(data)).run();
          const target={id:r.meta.last_row_id,data};
          const reply=analystReply({data,action:"cliente novo criado após confirmação; conversa/triagem dele aberta."});
          await recordExchange(env,target.id,body.operator,name,reply);
          return json({clientId:target.id,reply});
        };
        if(pendingName&&body.confirmClientId!==undefined&&body.confirmClientId!==null){
          await clearPendingName(env,body);
          if(+body.confirmClientId===0) return createNamedClient(pendingName);
          const target=clients.find(c=>c.id===+body.confirmClientId);
          if(target){
            const reply=analystReply({data:target.data,action:"reconheci o cliente existente confirmado por você e abri a conversa dele, sem duplicar."});
            await recordExchange(env,target.id,body.operator,pendingName,reply);
            return json({clientId:target.id,reply});
          }
        }
        if(pendingName&&answer){
          await clearPendingName(env,body);
          if(answer==="no"){
            const reply="Não criei um novo cliente. Me passe mais informações ou documentos para eu identificar/correlacionar.";
            const current=body.clientId?clients.find(c=>c.id===+body.clientId):null;
            if(current){ await recordExchange(env,current.id,body.operator,text,reply);
              return json({clientId:current.id,reply}); }
            return json({clientId:null,reply});
          }
          const corr=correlate(clients,{nome:pendingName},pendingName);
          if(corr.status==="linked"){
            const reply=analystReply({data:corr.client.data,action:"já existia cliente com esse nome; abri a conversa dele, sem duplicar."});
            await recordExchange(env,corr.client.id,body.operator,pendingName,reply);
            return json({clientId:corr.client.id,reply});
          }
          if(corr.status==="doubt"){
            return json({needsConfirmation:true,pendingNewClientName:pendingName,
              reply:"Encontrei possível correspondência com cliente existente. Confirme para eu não duplicar nem misturar:",
              candidates:corr.candidates.map(c=>({id:c.client.id,nome:c.client.data.nome}))});
          }
          return createNamedClient(pendingName);
        }
        if(pendingName&&!answer) await clearPendingName(env,body);
        if(onlyName&&body.confirmClientId===undefined){
          const corr=correlate(clients,{nome:onlyName},onlyName);
          if(corr.status==="linked"){
            const reply=analystReply({data:corr.client.data,action:"reconheci o cliente existente e abri a conversa dele, sem duplicar."});
            await recordExchange(env,corr.client.id,body.operator,text,reply);
            return json({clientId:corr.client.id,reply});
          }
          if(corr.status==="doubt"){
            return json({needsConfirmation:true,pendingNewClientName:onlyName,
              reply:"Encontrei possível correspondência com cliente existente. Confirme para eu não duplicar nem misturar:",
              candidates:corr.candidates.map(c=>({id:c.client.id,nome:c.client.data.nome}))});
          }
          await setPendingName(env,body,onlyName);
          return json({clientId:body.clientId||null,needsCreateConfirmation:true,
            pendingNewClientName:onlyName,reply:"Deseja criar um novo cliente?"});
        }
        if(onlyName&&body.confirmClientId!==undefined&&body.confirmClientId!==null){
          if(+body.confirmClientId===0) return createNamedClient(onlyName);
          const target=clients.find(c=>c.id===+body.confirmClientId);
          if(target){
            const reply=analystReply({data:target.data,action:"reconheci o cliente existente confirmado por você e abri a conversa dele, sem duplicar."});
            await recordExchange(env,target.id,body.operator,text,reply);
            return json({clientId:target.id,reply});
          }
        }
        // Pergunta global responde SÓ a lista global numerada, mesmo dentro da
        // conversa de um cliente: sem repetir o cartão/ficha dele, sem afirmar
        // registro/atualização e sem alterar dado nenhum. A troca fica gravada
        // na conversa aberta só para a tela não perder a resposta.
        if(!files.length&&intent==="list"){
          const reply=clientsOverview(clients);
          const current=body.clientId?clients.find(c=>c.id===+body.clientId):null;
          if(current){ await recordExchange(env,current.id,body.operator,text,reply);
            return json({clientId:current.id,reply}); }
          return json({clientId:null,reply});
        }
        // Regra dinâmica em forma de pergunta responde SÓ o guard + próximo
        // passo, sem cartão do cliente e sem registrar nada (banco citado na
        // pergunta é contexto, não atualização de cadastro).
        const infoKeys=Object.keys(fields).filter(k=>k!=="nome");
        if(!files.length&&intent==="dynamic"&&infoKeys.every(k=>k==="banco")){
          const current=body.clientId?clients.find(c=>c.id===+body.clientId):null;
          const corr=current?null:correlate(clients,fields,combined);
          const ctx=current||(corr?.status==="linked"?corr.client:null);
          const reply=dynamicAnswer(ctx?{...ctx.data,...(fields.banco?{banco:fields.banco}:{})}:(fields.banco?{banco:fields.banco}:null));
          if(ctx){ await recordExchange(env,ctx.id,body.operator,text,reply);
            return json({clientId:ctx.id,reply}); }
          return json({clientId:null,reply});
        }
        let target=null, action="";
        if(body.confirmClientId!==undefined&&body.confirmClientId!==null){
          if(+body.confirmClientId>0){ target=clients.find(c=>c.id===+body.confirmClientId); action="vinculado ao cliente confirmado por você, sem duplicar"; }
        } else if(body.clientId){
          target=clients.find(c=>c.id===+body.clientId);
          // Mesmo dentro de uma conversa: se identificadores apontam forte para outro cliente, correlaciona lá.
          const corr=correlate(clients,fields,combined);
          if(corr.status==="linked"&&corr.client.id!==body.clientId){ target=corr.client; action=`informação reconhecida como de ${target.data.nome||"outro cliente"} (${corr.why.join(", ")}), tratada na conversa dele, sem duplicar`; }
          else if(corr.status==="doubt"&&corr.candidates.some(c=>c.client.id!==body.clientId)){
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
            reply=await aiReply(env,{question:text,deterministic:reply,data:null,clients,intent});
            return json({clientId:null,reply});
          }
          const data={...emptyClient(),...fields};
          const r=await env.DB.prepare("INSERT INTO clients(data) VALUES(?)").bind(JSON.stringify(data)).run();
          target={id:r.meta.last_row_id,data}; action="não encontrei correspondência, então criei um cliente novo";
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
        const fileNotes=[];
        for(const f of files){
          const type=classifyDoc(f.name,f.text||"");
          if(type){ const doc=target.data.docs.find(d=>d.id===type); if(doc) doc.done=true;
            fileNotes.push(`${f.name}: identificado como “${doc?.title||type}”, pendência baixada.`); }
          else fileNotes.push(`${f.name}: recebido, mas tipo não identificado com segurança; pendência mantida para conferência.`);
        }
        if(!consultOnly&&/documentos recebidos e conferidos/i.test(text)){
          for(const d of target.data.docs) if(norm(text).includes(norm(d.title).split(" ")[0])) d.done=true;
        }
        if(applied||files.length) await saveClient(env,target.id,target.data);
        const userText=text||files.map(f=>"[arquivo] "+f.name).join("\n");
        const ins=await env.DB.prepare("INSERT INTO messages(client_id,role,operator,text) VALUES(?,?,?,?)")
          .bind(target.id,"user",String(body.operator||""),userText).run();
        for(const f of files){
          await env.DB.prepare("INSERT INTO attachments(client_id,message_id,name,mime,size,doc_type,extracted_text) VALUES(?,?,?,?,?,?,?)")
            .bind(target.id,ins.meta.last_row_id,String(f.name||""),String(f.mime||""),+f.size||0,classifyDoc(f.name,f.text||""),String(f.text||"").slice(0,30000)).run();
        }
        const history=await recentHistory(env,target.id);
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
        reply=await aiReply(env,{question:text,deterministic:reply,data:target.data,history,clients,intent});
        await env.DB.prepare("INSERT INTO messages(client_id,role,operator,text) VALUES(?,?,?,?)").bind(target.id,"assistant","",reply).run();
        return json({clientId:target.id,reply});
      }
      return json({error:"rota não encontrada"},404);
    }catch(e){
      const msg=String(e?.message||e);
      const dbProblem=/D1|no such table|SQLITE|database/i.test(msg);
      return json({error:dbProblem?("Erro no banco D1: "+msg):msg, ...(dbProblem?{setup:SETUP,db:false}:{})},500);
    }
  }
};

import test from "node:test";
import assert from "node:assert/strict";
import worker, { PERSONALITY, runAi } from "../src/index.js";
import { HTML } from "../src/ui.js";
import { emptyClient } from "../src/logic.js";

// D1 simulado em memória, começando SEM tabelas (reproduz o deploy real).
function fakeDB(){
  const tables={pending_client_creations:[]}; let seq={clients:0,messages:0,attachments:0};
  const stmt=sql=>({
    sql, args:[],
    bind(...a){this.args=a;return this;},
    async run(){
      if(/^CREATE (TABLE|INDEX)/.test(sql)){
        const m=sql.match(/CREATE TABLE IF NOT EXISTS (\w+)/); if(m&&!tables[m[1]])tables[m[1]]=[];
        return {meta:{last_row_id:0}};
      }
      if(/^DELETE FROM pending_client_creations/.test(sql)){
        tables.pending_client_creations=tables.pending_client_creations.filter(r=>r.session_key!==this.args[0]);
        return {meta:{}};
      }
      let m=sql.match(/INSERT INTO (\w+)\(([^)]+)\)/);
      if(m){const cols=m[2].split(",");const row={id:++seq[m[1]]};
        cols.forEach((c,i)=>row[c.trim()]=this.args[i]);
        if(m[1]==="pending_client_creations"){
          tables[m[1]]=tables[m[1]].filter(r=>r.session_key!==row.session_key);
        }
        tables[m[1]].push(row);
        return {meta:{last_row_id:row.id}};}
      m=sql.match(/UPDATE clients SET data=\?/);
      if(m){const row=tables.clients.find(r=>r.id===this.args[1]);row.data=this.args[0];return {meta:{}};}
      throw new Error("SQL não simulado: "+sql);
    },
    async all(){
      if(/COUNT\(\*\)/.test(sql))return {results:[{n:tables.clients.length}]};
      if(/FROM clients/.test(sql))return {results:[...tables.clients].reverse().map(r=>({id:r.id,data:r.data}))};
      if(/FROM pending_client_creations/.test(sql))return {results:tables.pending_client_creations.filter(r=>r.session_key===this.args[0])};
      if(/FROM messages/.test(sql)){let rows=tables.messages.filter(r=>r.client_id===this.args[0]);
        if(/ORDER BY id DESC/.test(sql))rows=[...rows].reverse();
        const lim=sql.match(/LIMIT (\d+)/); if(lim)rows=rows.slice(0,+lim[1]);
        return {results:rows};}
      throw new Error("SQL não simulado: "+sql);
    },
  });
  return {prepare:stmt, async batch(stmts){for(const s of stmts)await s.run();}, _tables:tables};
}
const req=(path,body)=>new Request("https://allank.example"+path,body?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{});

test("script da tela compila (regressão: regex de PDF quebrava todos os botões)",()=>{
  const script=HTML.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(()=>new Function(script));
  assert.match(script,/Enter/); assert.match(script,/stagedFiles/);
  // Edição manual da Triagem: autosave ao digitar/sair do campo + verde nos 100%
  assert.match(script,/oninput='fieldEdit\(this\)'/); assert.match(script,/onblur='fieldBlur\(\)'/);
  assert.match(script,/Salvo automaticamente/); assert.match(script,/badge ok/);
  assert.match(script,/doneBanner/); assert.match(script,/fichaPreview/); assert.match(script,/whatsPreview/); assert.match(script,/execCommand/); assert.match(HTML,/\.badge\.ok\{background:#2e7d32\}/);
  // Abertura/reload sempre no Assistente geral, topo só “Michelangelo”
  assert.match(HTML,/<span id="contextSeal" style="display:none"><\/span><strong id="title">Michelangelo<\/strong>/);
  assert.doesNotMatch(HTML,/Chat geral — sem cliente/);
  assert.doesNotMatch(HTML,/>📞 Ligar para o Michelangelo</);
  // Telefone verde à esquerda do microfone no composer, ícones SVG
  assert.ok(HTML.indexOf('id="voiceCall"')<HTML.indexOf('id="mic"'));
  assert.match(HTML,/#voiceCall\{color:#22c55e/);
  assert.match(HTML,/id="voiceCall" class="iconBtn"[^>]*aria-label="Ligar para o Michelangelo"[^>]*><svg/);
  assert.match(HTML,/id="mic" class="iconBtn"[^>]*aria-label="Ditar por voz"[^>]*><svg/);
  assert.match(script,/call-listening/); assert.match(script,/call-thinking/); assert.match(script,/call-speaking/);
  assert.match(script,/aria-pressed/);
  assert.match(script,/generalMode=true/);
  assert.match(script,/await loadClients\(\);\s*await openGeneral\(\);/);
  assert.match(script,/async function openGeneral\(\)\{\s*closeTriage\(\);generalMode=true;current=null;setGeneralHeader\(\);/);
  assert.match(script,/function setGeneralHeader\(\)\{\$\("title"\)\.textContent="Michelangelo";\$\("contextSeal"\)\.textContent="";\$\("contextSeal"\)\.style\.display="none"/);
  assert.match(script,/showContextSeal\("Cliente: "\+\(c\.data\.nome/);
  for(const marker of ["Ligar para o Michelangelo","voiceCall","SpeechRecognition","speechSynthesis","Ouvindo","Microfone negado","Mensagem para Michelangelo","triagePanel","emptyChat","suggestions","fileChip","SpeechRecognition","copyMessage","revealReply","Base de conhecimento","CLIENTES RECENTES","needsContextConfirmation","confirmContext","É pergunta geral","É de um cliente","contextSeal"]) assert.match(HTML,new RegExp(marker));
  // Regressão: conversa abre no fim (Assistente geral e cliente), sem barra no topo
  assert.match(script,/function scrollChatToBottom\(\)\{const w=\$\("chatWrap"\);if\(!w\)return;const go=\(\)=>\{w\.scrollTop=w\.scrollHeight;\};go\(\);requestAnimationFrame/);
  assert.doesNotMatch(script,/\$\("chat"\)\.scrollTop/);
  assert.doesNotMatch(script,/scrollTop=1e9/);
  assert.ok(script.includes('scrollChatToBottom();$("text").focus({preventScroll:true});'));
  assert.match(script,/window\.openClient=async id=>[\s\S]*?renderTriagem\(\);renderList\(\);clearProcessing\(\);scrollChatToBottom\(\);/);
  assert.ok((script.match(/scrollChatToBottom\(\);/g)||[]).length>=8);
  assert.match(HTML,/#composer\{[^}]*flex:0 0 auto\}/);
  // Regressão: voz não duplica (um turno, mic fechado ao falar, uma fala/resposta)
  assert.match(script,/let voiceActive=false,voiceRec=null,voiceCapture=null,voiceState="off",voiceGen=0,voiceTurnSeq=0,voiceBusy=false,voiceLastSpokenKey=""/);
  assert.match(script,/function voiceListen\(\)\{\s*if\(!voiceActive\|\|voiceBusy\|\|voiceRec\|\|voiceCapture\)return;/);
  assert.match(script,/if\(handled\|\|gen!==voiceGen\)return;/);
  assert.match(script,/if\(e\.results\[i\]\.isFinal\)/);
  assert.match(script,/function voiceSpeak\(reply,turnId,requestText,fullReply\)\{[\s\S]*?key===voiceLastSpokenKey[\s\S]*?voiceStopRec\(\);[\s\S]*?speechSynthesis\.cancel\(\);[\s\S]*?let finished=false;/);
  assert.match(script,/Pendências ficam escritas na tela/);
  assert.match(script,/voiceSpeak\(j\.spokenReply\|\|j\.reply,turnId,text,j\.reply\)/);
  assert.match(script,/canUseOrientation/);
  assert.match(script,/knowledge_entry_ids/);
  assert.match(script,/async function voiceTurn\(text\)\{\s*if\(voiceBusy\)return;voiceBusy=true;/);
  assert.equal((script.match(/speechSynthesis\.speak\(/g)||[]).length,1);
  assert.doesNotMatch(script,/u\.onend=\(\)=>\{if\(voiceActive\)voiceListen\(\);\};/);
  // Escuta melhorada SEM caixinha: grava a frase com pausas (VAD/silêncio),
  // transcreve no servidor (Whisper pt-BR) e manda direto para a conversa;
  // WebSpeech contínuo é só reserva, sem confirmação editável.
  assert.match(script,/VOICE_SILENCE_MS=2400,VOICE_FRAGMENT_SILENCE_MS=3400/);
  assert.match(script,/async function startAudioCapture/);
  assert.match(script,/getUserMedia\(\{audio:\{/);
  assert.match(script,/echoCancellation:true,noiseSuppression:true,autoGainControl:true/);
  assert.match(script,/new MediaRecorder/);
  assert.match(script,/getFloatTimeDomainData/);
  assert.match(script,/async function transcribeBlob/);
  assert.match(script,/api\("\/api\/transcribe"/);
  assert.match(script,/voiceUseFallback=true/);
  assert.match(script,/function voiceListenWebSpeech/);
  assert.equal((script.match(/rec\.continuous=true/g)||[]).length,2);
  assert.equal((script.match(/rec\.interimResults=true/g)||[]).length,2);
  assert.match(script,/rec\.maxAlternatives=3/);
  assert.match(script,/function joinSpeechParts/);
  assert.match(script,/function correctSpeechTerms/);
  assert.match(script,/Michelangelo/); assert.match(script,/Quinto Andar/); assert.match(script,/SIOPI/);
  assert.doesNotMatch(HTML,/id="voiceBar"|id="voiceTranscript"|Confirmar e enviar|Continuar ouvindo|Confira o que eu ouvi/);
  assert.doesNotMatch(script,/showVoiceTranscript|hideVoiceTranscript|isImportantVoiceCommand|voiceConfirming/);
  assert.match(script,/voiceRestartTimer=setTimeout/);
  assert.match(script,/voiceErrors>=5/);
  // Telefone verde desligado; vermelho durante toda a ligação.
  assert.match(HTML,/#voiceCall\{color:#22c55e/);
  assert.match(HTML,/#voiceCall\.call-active[^}]*color:#f87171/);
  assert.match(script,/classList\.toggle\("call-active",st!=="off"\)/);
  // Personalidade tipo Ludo + voz pt-BR natural, sem frase corporativa
  assert.match(PERSONALITY,/parecido com o Ludo/);
  assert.match(PERSONALITY,/Boa, Cadinho\. E aí, o que pegou\?/);
  assert.match(PERSONALITY,/Nunca diga:/);
  assert.match(script,/function voicePick\(\)/);
  assert.match(script,/getVoices\(\)/);
  assert.match(script,/natural\|neural\|online/);
  assert.match(script,/u\.rate=1\.10;u\.pitch=1\.0/);
  assert.match(script,/setTimeout\(speakNext,70\)/);
  assert.match(script,/split\("Fontes da base:"\)/);
  // Regressão Cadinho: "Processando..." não fica preso após resposta/erro/
  // timeout, texto ou voz; abrir cliente não sai antes de limpar o status.
  assert.match(script,/function clearProcessing\(proc\)/);
  assert.match(script,/finally\{\s*clearProcessing\(proc\);scrollChatToBottom\(\);/);
  assert.match(script,/AbortController[\s\S]*?setTimeout\(\(\)=>ctl\.abort\(\),90000\)/);
  assert.match(script,/AbortError[\s\S]*?timeout/);
  assert.doesNotMatch(script,/await openClient\(current\);return;\}/);
  assert.match(script,/j\.openTriage[\s\S]*?triagePanel.*classList\.add\("open"\)/);
  // Regressão visual: sair do cliente fecha Triagem (Assistente geral/Novo
  // chat) para o painel não cobrir o composer/botão Enviar.
  assert.match(script,/function closeTriage\(\)\{\$\("triagePanel"\)\.classList\.remove\("open"\);\$\("triageToggle"\)\.classList\.remove\("active"\);\}/);
  assert.match(script,/\$\("new"\)\.onclick=\(\)=>\{closeTriage\(\);generalMode=false;current=null;/);
  assert.match(script,/\$\("general"\)\.onclick=openGeneral;/);
  assert.match(script,/clearTimeout\(saveTimer\);switchTab\("chat"\);/);
  assert.match(script,/renderedClientId=null;renderTriagem\(\);/);
  assert.match(script,/voiceTurn[\s\S]*?Processando\.\.\. pode digitar[\s\S]*?clearProcessing\(\);scrollChatToBottom\(\);[\s\S]*?voiceSpeak/);
});

test("sem binding DB: erro claro com instruções, sem fingir que salvou",async()=>{
  const r=await worker.fetch(req("/api/clients"),{});
  assert.equal(r.status,500);
  const j=await r.json(); assert.match(j.error,/DB/); assert.match(j.setup,/Bindings/);
});

test("D1 sem tabelas: cria schema, aceita texto e 7 PDFs, persiste e correlaciona",async()=>{
  const env={DB:fakeDB()};
  let r=await worker.fetch(req("/api/health"),env);
  assert.equal(r.status,200); assert.equal((await r.json()).db,true);

  r=await worker.fetch(req("/api/message",{operator:"Operador 1",files:[],
    text:"Chegou pelo WhatsApp. Cliente Teste Cloudflare Silva, CPF 22222222222, nascimento 02/02/1991, telefone (81) 92222-2222, e-mail teste.cloudflare@exemplo.com. Solteiro, só ele compõe renda, renda CLT de R$ 9000. Quer imóvel em Recife/PE de R$ 400000, entrada de R$ 80000, saldo de FGTS R$ 30000, prazo pretendido de 360 meses. Não é indicação Quinto Andar. Banco pretendido: Caixa."}),env);
  assert.equal(r.status,200);
  const created=await r.json(); assert.ok(created.clientId);
  assert.match(created.reply,/Teste Cloudflare Silva/);

  const names=["01-identificacao-cpf.pdf","02-comprovante-residencia.pdf","03-certidao-estado-civil.pdf","04-comprovantes-renda.pdf","05-ctps-fgts.pdf","06-imovel-matricula-vendedor.pdf","07-origem-confirmada.pdf"];
  r=await worker.fetch(req("/api/message",{operator:"Operador 1",text:"",
    files:names.map(name=>({name,mime:"application/pdf",size:800,text:"Cliente Teste Cloudflare Silva CPF 22222222222 "+name}))}),env);
  assert.equal(r.status,200);
  const attached=await r.json();
  assert.equal(attached.clientId,created.clientId); // sem duplicar
  assert.match(attached.reply,/pendência baixada/);

  r=await worker.fetch(req("/api/clients"),env);
  const {clients}=await r.json();
  const teste=clients.find(c=>c.id===created.clientId);
  assert.ok(teste); assert.equal(teste.data.docs.filter(d=>d.done).length,7);
  assert.equal(clients.filter(c=>c.data.nome==="Teste Cloudflare Silva").length,1);

  r=await worker.fetch(req("/api/clients/"+created.clientId+"/messages"),env);
  const {messages}=await r.json(); assert.ok(messages.length>=4);
});

test("edição manual na Triagem salva, baixa pendências, persiste e fica 100%",async()=>{
  const env={DB:fakeDB()};
  // Cliente fictício incompleto (só nome), como a Juliana de exemplo na tela.
  let r=await worker.fetch(req("/api/message",{operator:"Operador 1",files:[],
    text:"Cliente Juliana Teste Pereira chegou pelo WhatsApp."}),env);
  const {clientId}=await r.json(); assert.ok(clientId);
  r=await worker.fetch(req("/api/clients"),env);
  let juliana=(await r.json()).clients.find(c=>c.id===clientId);
  const antes=juliana.pendencias; assert.ok(antes>9);
  for(const label of ["Telefone/WhatsApp do cliente","E-mail do cliente","Composição de renda","Renda relatada",
    "Cidade e valor do imóvel","Entrada informada","Saldo de FGTS que pretende usar","Prazo pretendido","Banco/produto a definir"])
    assert.ok(juliana.pendenciasList.includes(label),label);

  // Edição manual dos campos, com formatos como a pessoa digita na tela.
  const data={...juliana.data,cpf:"111.111.111-11",nascimento:"15/03/1992",
    telefone:"(81) 91111-1111",email:"Juliana.Teste@Exemplo.com",origem:"WhatsApp",
    quintoAndar:"Não",estadoCivil:"Casado(a)",composicaoRenda:"Só o 1º proponente",
    renda:"R$ 12.000",tipoRenda:"CLT",cidade:"Paulista/PE",valorImovel:"450.000",
    entrada:"110000",fgts:"60000",prazo:"420 meses",banco:"Itaú"};
  r=await worker.fetch(req("/api/clients/"+clientId+"/save",{data}),env);
  assert.equal(r.status,200);
  const saved=await r.json();
  assert.equal(saved.client.data.cpf,"11111111111");
  assert.equal(saved.client.data.renda,"12000");
  assert.equal(saved.client.data.nascimento,"1992-03-15");
  assert.equal(saved.client.pendencias,7); // só os 7 documentos
  for(const label of ["Telefone/WhatsApp do cliente","Renda relatada","Banco/produto a definir"])
    assert.ok(!saved.client.pendenciasList.includes(label),label);

  // Marca documentos na triagem -> 100%, zero pendências (estado verde na tela).
  data.docs=data.docs.map(d=>({...d,done:true}));
  r=await worker.fetch(req("/api/clients/"+clientId+"/save",{data}),env);
  const full=await r.json();
  assert.equal(full.client.progress,100); assert.equal(full.client.pendencias,0);
  assert.deepEqual(full.client.pendenciasList,[]);

  // Persistência após "reload": reler clientes do D1 simulado.
  r=await worker.fetch(req("/api/clients"),env);
  juliana=(await r.json()).clients.find(c=>c.id===clientId);
  assert.equal(juliana.progress,100); assert.equal(juliana.pendencias,0);
  assert.equal(juliana.data.telefone,"81911111111");
  assert.equal(juliana.data.cidade,"Paulista/PE");

  // Prévia/cópia: ficha e WhatsApp numeradas a partir do cliente salvo.
  r=await worker.fetch(req("/api/clients/"+clientId+"/copy?kind=ficha"),env);
  assert.match((await r.json()).text,/1\. Cliente: Juliana Teste Pereira/);
  r=await worker.fetch(req("/api/clients/"+clientId+"/copy?kind=whatsapp"),env);
  const whats=(await r.json()).text;
  assert.match(whats,/Recebi tudo o que faltava/);
  assert.match(whats,/\n1\. Documentos e informações recebidos\./); // prévia WhatsApp numerada mesmo 100%

  // Cliente inexistente não finge salvar.
  r=await worker.fetch(req("/api/clients/999/save",{data}),env);
  assert.equal(r.status,404);
});

test("inteligência: pergunta livre, status, dinâmico sem fonte, ficha/WhatsApp, divergência",async()=>{
  const env={DB:fakeDB()};
  const send=async(body)=>{const r=await worker.fetch(req("/api/message",{operator:"Operador 1",files:[],...body}),env);
    assert.equal(r.status,200); return r.json();};

  // Cliente novo incompleto: estrutura numerada + pergunta que destrava.
  let j=await send({text:"Chegou pelo WhatsApp, indicação de corretor. Cliente Juliana Teste Pereira, renda CLT de R$ 12000, só ela compõe renda. Quer imóvel em Paulista/PE de R$ 450000."});
  assert.ok(j.clientId);
  assert.match(j.reply,/Situação atual: Juliana Teste Pereira/);
  assert.match(j.reply,/Pendências \(\d+\):\n1\. /);
  assert.match(j.reply,/Pergunta para destravar: É cliente de indicação Quinto Andar\?/);
  const julianaId=j.clientId;

  // Como está a Juliana: correlaciona, não duplica, não altera triagem.
  j=await send({text:"como está a Juliana?"});
  assert.equal(j.clientId,julianaId);
  assert.doesNotMatch(j.reply,/registrada e triagem atualizada|Ação executada/); // consulta não afirma registro

  // Pergunta livre no Novo chat: lista numerada, sem criar cliente.
  j=await send({text:"quais clientes ainda têm pendência?"});
  assert.equal(j.clientId,null);
  assert.match(j.reply,/Situação atual dos clientes:\n1\. /);
  assert.match(j.reply,/Juliana Teste Pereira/);

  // Regressão teste ao vivo: pergunta global DENTRO da conversa da Juliana
  // responde só a lista global numerada, sem cartão/ficha dela e sem afirmar
  // registro/atualização.
  j=await send({clientId:julianaId,text:"quais clientes ainda têm pendência?"});
  assert.equal(j.clientId,julianaId);
  assert.match(j.reply,/^Situação atual dos clientes:\n1\. /);
  assert.doesNotMatch(j.reply,/Situação atual: Juliana|O que já está ok|FICHA CRM CB|registrada e triagem atualizada|Leitura do analista/);

  // Regressão Cadinho: dentro da Juliana, pendências são só dela; todos só
  // quando pedir explicitamente. Cria outra cliente para provar que não vaza.
  j=await send({text:"Cliente Marina Exemplo da Silva, telefone (81) 90000-1111, renda CLT de R$ 11000."});
  assert.ok(j.clientId); assert.notEqual(j.clientId,julianaId);
  j=await send({clientId:julianaId,text:"quais são as pendências desse cliente?"});
  assert.equal(j.clientId,julianaId);
  assert.match(j.reply,/Situação atual: Juliana Teste Pereira/);
  assert.match(j.reply,/Pendências \(\d+\):\n1\. /);
  assert.doesNotMatch(j.reply,/Situação atual dos clientes|Marina Exemplo/);
  j=await send({clientId:julianaId,text:"quais são as pendências de todos os clientes?"});
  assert.match(j.reply,/^Situação atual dos clientes:/);
  assert.match(j.reply,/Juliana Teste Pereira/);
  assert.match(j.reply,/Marina Exemplo da Silva/);

  // Navegação a partir do Assistente geral: entra na Juliana sem duplicar,
  // sem pendências de todos, abrindo conversa/triagem; já nela, só confirma.
  let rNav=await worker.fetch(req("/api/general-message",{operator:"Cadinho",files:[],
    text:"Michelangelo, entra na parte da cliente Juliana Teste Pereira"}),env);
  assert.equal(rNav.status,200); j=await rNav.json();
  assert.equal(j.clientId,julianaId); assert.equal(j.navigation,true);
  assert.equal(j.openTriage,true); assert.equal(j.alreadyThere,false);
  assert.match(j.reply,/Entrei na conversa de Juliana Teste Pereira/);
  assert.match(j.reply,/triagem de Juliana Teste Pereira/);
  assert.doesNotMatch(j.reply,/triagem dele|dele\(a\)|Marina|Situação atual dos clientes/);
  j=await send({clientId:julianaId,text:"abre a conversa da Juliana"});
  assert.equal(j.clientId,julianaId); assert.equal(j.alreadyThere,true);
  assert.match(j.reply,/Já estamos na conversa de Juliana Teste Pereira/);
  j=await send({text:"entra no cliente Nome Inexistente Teste"});
  assert.equal(j.navigation,false); assert.match(j.reply,/Não criei ninguém/);
  const navClients=(await (await worker.fetch(req("/api/clients"),env)).json()).clients;
  assert.equal(navClients.filter(c=>c.data.nome==="Juliana Teste Pereira").length,1);
  assert.equal(navClients.some(c=>/Inexistente/.test(c.data.nome||"")),false);

  // Regressão: taxa/FGTS dentro da conversa responde só o guard + próximo
  // passo, sem cartão completo da Juliana e sem alterar o cadastro.
  j=await send({clientId:julianaId,text:"qual a taxa e a parcela? pode usar o FGTS?"});
  assert.equal(j.clientId,julianaId);
  assert.match(j.reply,/não localizado nas fontes atuais/);
  assert.match(j.reply,/Próximo passo:/);
  assert.doesNotMatch(j.reply,/Situação atual:|O que já está ok|Pendências \(|registrada e triagem atualizada/);

  // Taxa/FGTS sem fonte: guard determinístico, mesmo com IA tentando inventar.
  let aiCalled=false;
  env.AI={run:async()=>{aiCalled=true;return {response:"Taxa de 9,99% e aprovação garantida."};}};
  j=await send({text:"qual a taxa e a parcela da Juliana? pode usar o FGTS?"});
  assert.equal(j.clientId,null); // pergunta geral no Novo chat não correlaciona
  assert.match(j.reply,/não localizado nas fontes atuais/i);
  assert.doesNotMatch(j.reply,/9,99|garantida/);
  assert.equal(aiCalled,false); // regra dinâmica nem chama a IA

  // IA que inventa em pergunta comum é descartada; fica o determinístico.
  j=await send({text:"como está a Juliana?"});
  assert.doesNotMatch(j.reply,/9,99|Leitura do analista/);

  // IA boa entra curta, como leitura do analista, sem repetir pendências.
  env.AI={run:async(model,opts)=>{
    assert.match(opts.messages[0].content,/fonte de verdade/);
    assert.match(opts.messages[1].content,/historicoRecente/);
    assert.match(opts.messages[1].content,/Juliana Teste Pereira/);
    return {response:"Falta confirmar a origem antes de cobrar documentos."};}};
  j=await send({text:"como está a Juliana?"});
  assert.match(j.reply,/Leitura do analista:\nFalta confirmar a origem/);

  // Ficha e WhatsApp pedidos: artefato limpo, sem IA colada no fim.
  delete env.AI;
  j=await send({text:"prepara a ficha do CRM CB da Juliana"});
  assert.match(j.reply,/nada foi lançado/); assert.match(j.reply,/1\. Cliente: Juliana Teste Pereira/);
  j=await send({text:"monta a mensagem de WhatsApp da Juliana"});
  assert.match(j.reply,/nada foi enviado/); assert.match(j.reply,/Olá, Juliana!/);

  // Documento correlacionado com dado divergente: baixa pendência e aponta.
  j=await send({text:"",files:[{name:"04-comprovantes-renda.pdf",mime:"application/pdf",size:900,
    text:"Comprovante de renda Juliana Teste Pereira CPF 11111111111 renda CLT de R$ 15000"}]});
  assert.equal(j.clientId,julianaId);
  assert.match(j.reply,/Divergências para conferir:\n1\. Renda relatada: estava “12000”, chegou “15000” \(documento\)/);
  assert.match(j.reply,/pendência baixada/);
  const r=await worker.fetch(req("/api/clients"),env);
  const clients=(await r.json()).clients;
  assert.equal(clients.filter(c=>c.data.nome==="Juliana Teste Pereira").length,1);
  assert.equal(clients.find(c=>c.id===julianaId).data.renda,"15000"); // documento prevalece
});

test("só nome: pergunta antes de criar; confirma cria/abre; nega não cria; existente não duplica",async()=>{
  const env={DB:fakeDB()};
  const send=async(body)=>{const r=await worker.fetch(req("/api/message",
    {operator:"Operador 1",sessionId:"teste-sessao",files:[],...body}),env);
    assert.equal(r.status,200); return r.json();};
  const names=async()=>{const r=await worker.fetch(req("/api/clients"),env);
    return (await r.json()).clients.map(c=>c.data.nome);};

  // Só nome novo: pergunta exatamente e NÃO cria.
  let j=await send({text:"Carlos Novo Teste"});
  assert.equal(j.needsCreateConfirmation,true);
  assert.equal(j.reply,"Deseja criar um novo cliente?");
  assert.equal(j.pendingNewClientName,"Carlos Novo Teste");
  assert.ok(!(await names()).includes("Carlos Novo Teste"));

  // Negação: não cria e pede mais informações.
  j=await send({text:"não"});
  assert.equal(j.clientId,null);
  assert.match(j.reply,/Não criei um novo cliente/);
  assert.match(j.reply,/mais informações/);
  assert.ok(!(await names()).includes("Carlos Novo Teste"));

  // De novo só o nome + confirmação: cria e retorna id para abrir conversa/triagem.
  j=await send({text:"Carlos Novo Teste"});
  assert.equal(j.reply,"Deseja criar um novo cliente?");
  j=await send({text:"pode criar"});
  assert.ok(j.clientId);
  assert.match(j.reply,/Situação atual: Carlos Novo Teste/);
  assert.match(j.reply,/cliente novo criado após confirmação/);
  const carlosId=j.clientId;
  assert.equal((await names()).filter(n=>n==="Carlos Novo Teste").length,1);

  // Só nome existente: correlaciona/abre o mesmo, sem duplicar e sem perguntar criação.
  j=await send({text:"Carlos Novo Teste"});
  assert.equal(j.clientId,carlosId);
  assert.equal(j.needsCreateConfirmation,undefined);
  assert.match(j.reply,/sem duplicar/);
  assert.equal((await names()).filter(n=>n==="Carlos Novo Teste").length,1);

  // Pergunta/status sobre existente não dispara criação.
  j=await send({text:"como está o Carlos Novo Teste?"});
  assert.equal(j.clientId,carlosId);
  assert.equal(j.needsCreateConfirmation,undefined);

  // Nome acompanhado de dados: fluxo atual, cria/correlaciona sem pergunta.
  j=await send({text:"Cliente Ana Silva Teste, telefone (81) 93333-3333, renda CLT de R$ 7000, só ela compõe renda."});
  assert.ok(j.clientId);
  assert.equal(j.needsCreateConfirmation,undefined);
  assert.ok((await names()).includes("Ana Silva Teste"));
});


test("Novo chat: saudação/pergunta geral não cria nem correlaciona cliente em branco",async()=>{
  const env={DB:fakeDB()};
  const send=async(body)=>{const r=await worker.fetch(req("/api/message",
    {operator:"Operador 1",sessionId:"geral-sessao",files:[],...body}),env);
    assert.equal(r.status,200); return r.json();};
  const clients=async()=>{const r=await worker.fetch(req("/api/clients"),env);
    return (await r.json()).clients;};

  // Cliente em branco/genérico pré-existente, como o "Sem nome" real.
  env.DB._tables.clients=[]; env.DB._tables.messages=[]; env.DB._tables.clients.push({id:99,data:JSON.stringify(emptyClient())});
  assert.equal((await clients()).length,1);

  let j=await send({text:"olá"});
  assert.equal(j.clientId,null); assert.equal(j.general,true);
  assert.doesNotMatch(j.reply,/Sou o Michelangelo/);
  assert.equal(j.canUseAsOrientation,false);
  assert.doesNotMatch(j.reply,/Pendências|Situação atual/);
  assert.equal((await clients()).length,1);
  assert.equal(env.DB._tables.messages.length,0);

  j=await send({text:"olá, você está funcionando?"});
  assert.equal(j.clientId,null); assert.equal(j.general,true);
  assert.match(j.reply,/Tô funcionando sim/);
  assert.doesNotMatch(j.reply,/Não localizado nas fontes atuais|Pendências|Situação atual/);
  assert.equal((await clients()).length,1);
  assert.equal(env.DB._tables.messages.length,0);

  // Bug real: "como usar o fgts" caiu no cliente em branco com 22 pendências.
  j=await send({text:"como usar o fgts"});
  assert.equal(j.clientId,null); assert.equal(j.general,true);
  assert.match(j.reply,/não localizado nas fontes atuais/i);
  assert.match(j.reply,/aplique isso a algum cliente/);
  assert.doesNotMatch(j.reply,/Pendências \(22\)|Situação atual/);
  assert.equal((await clients()).length,1);
  assert.equal(env.DB._tables.messages.length,0);

  j=await send({text:"qual banco aceita autônomo?"});
  assert.equal(j.clientId,null); assert.equal(j.general,true);
  assert.match(j.reply,/não localizado nas fontes atuais/i);
  assert.equal((await clients()).length,1);
  assert.equal(env.DB._tables.messages.length,0);

  // Nome+dado continua intake e cria/correlaciona normalmente.
  j=await send({text:"Cliente Ana Silva Teste, telefone (81) 93333-3333, renda CLT de R$ 7000, só ela compõe renda."});
  assert.ok(j.clientId); assert.notEqual(j.clientId,99);
  const anaId=j.clientId;
  assert.equal((await clients()).length,2);

  // Pergunta geral depois do intake não altera a triagem da Ana.
  const before=(await clients()).find(c=>c.id===anaId);
  const msgBefore=env.DB._tables.messages.length;
  j=await send({text:"como usar o fgts"});
  assert.equal(j.clientId,null);
  const after=(await clients()).find(c=>c.id===anaId);
  assert.deepEqual(after.data,before.data);
  assert.equal(after.pendencias,before.pendencias);
  assert.equal(env.DB._tables.messages.length,msgBefore);

  // Só nome continua perguntando antes de criar.
  j=await send({text:"Bruno Novo Teste"});
  assert.equal(j.needsCreateConfirmation,true);
  assert.equal(j.reply,"Deseja criar um novo cliente?");
  assert.equal((await clients()).length,2);
  j=await send({text:"não"});
  assert.equal(j.clientId,null);
  assert.equal((await clients()).length,2);

  // Documento continua correlacionando com cliente existente, sem duplicar.
  j=await send({text:"",files:[{name:"04-comprovantes-renda.pdf",mime:"application/pdf",size:900,
    text:"Comprovante de renda Ana Silva Teste telefone 81933333333 renda CLT de R$ 7000"}]});
  assert.equal(j.clientId,anaId);
  assert.match(j.reply,/pendência baixada/);
  assert.equal((await clients()).length,2);
});


test("dúvida de contexto: pergunta ao operador antes de salvar em cliente",async()=>{
  const env={DB:fakeDB()};
  env.DB._tables.clients=[]; env.DB._tables.messages=[];
  env.DB._tables.clients.push({id:99,data:JSON.stringify(emptyClient())});
  const send=async(body)=>{const r=await worker.fetch(req("/api/message",
    {operator:"Operador 1",sessionId:"duvida-sessao",files:[],...body}),env);
    assert.equal(r.status,200); return r.json();};
  const count=async()=>{const r=await worker.fetch(req("/api/clients"),env);
    return (await r.json()).clients.length;};

  let j=await send({text:"renda CLT de R$ 7000"});
  assert.equal(j.clientId,null);
  assert.equal(j.context,"doubt");
  assert.equal(j.contextLabel,"Dúvida de contexto — nada salvo");
  assert.equal(j.needsContextConfirmation,true);
  assert.match(j.reply,/cliente específico ou é uma pergunta geral/);
  assert.match(j.reply,/Não salvei em cliente nenhum/);
  assert.equal(await count(),1);
  assert.equal(env.DB._tables.messages.length,0);

  // Operador confirma que é geral: responde pela base, sem salvar em cliente.
  j=await send({text:"renda CLT de R$ 7000",contextChoice:"general"});
  assert.equal(j.clientId,null); assert.equal(j.context,"general");
  assert.equal(j.contextLabel,"Assistente geral");
  assert.equal(await count(),1);
  assert.equal(env.DB._tables.messages.length,0);

  // Operador confirma que é de cliente, mas sem identificação: pede qual, não salva.
  j=await send({text:"renda CLT de R$ 7000",contextChoice:"client"});
  assert.equal(j.clientId,null); assert.equal(j.context,"client");
  assert.equal(j.needsClientIdentification,true);
  assert.match(j.reply,/Qual cliente\?/);
  assert.equal(await count(),1);
  assert.equal(env.DB._tables.messages.length,0);
});


test("regressão: pasta/atualizar campo entra no cliente, confirma curto, sem fonte nem lista",async()=>{
  const env={DB:fakeDB()};
  const send=async(body)=>{const r=await worker.fetch(req(body.general?"/api/general-message":"/api/message",
    {operator:"Cadinho",files:[],...body}),env); assert.equal(r.status,200); return r.json();};
  let j=await send({text:"Cliente Juliana Teste Pereira, telefone (81) 91111-1111, renda CLT de R$ 12000."});
  const julianaId=j.clientId; assert.ok(julianaId);
  j=await send({text:"Cliente Marina Exemplo da Silva, telefone (81) 90000-1111, renda CLT de R$ 11000."});
  assert.ok(j.clientId);
  // Pasta pelo Assistente geral: entra de verdade (clientId+triagem), sem fonte.
  j=await send({general:true,text:"abre a pasta da Juliana Teste Pereira"});
  assert.equal(j.clientId,julianaId); assert.equal(j.navigation,true); assert.equal(j.openTriage,true);
  assert.match(j.reply,/Abri a pasta de Juliana Teste Pereira/);
  assert.match(j.reply,/conversa e triagem de Juliana Teste Pereira na tela/);
  assert.doesNotMatch(j.reply,/triagem dele|dele\(a\)|Fontes da base|Pendências \(|Marina|vou criar/i);
  // Abrir + atualizar nascimento: só o campo, pendência relacionada baixa.
  j=await send({general:true,voice:true,
    text:"abre a conversa da Juliana Teste Pereira e atualiza a data de nascimento para 15/03/1992"});
  assert.equal(j.clientId,julianaId); assert.equal(j.openTriage,true);
  assert.match(j.reply,/atualizei data de nascimento para 15\/03\/1992/);
  assert.match(j.reply,/pendência de data de nascimento baixou/);
  assert.doesNotMatch(j.reply,/Pendências \(|Fontes da base|Marina/);
  assert.ok(j.spokenReply.length<=300);
  let clients=(await (await worker.fetch(req("/api/clients"),env)).json()).clients;
  let juliana=clients.find(c=>c.id===julianaId);
  assert.equal(juliana.data.nascimento,"1992-03-15");
  assert.ok(!juliana.pendenciasList.includes("Data de nascimento"));
  assert.equal(clients.filter(c=>c.data.nome==="Juliana Teste Pereira").length,1);
  // Sem a data, mas já informada na conversa: reaproveita sem perguntar de novo.
  j=await send({clientId:julianaId,text:"atualiza a data de nascimento"});
  assert.match(j.reply,/data de nascimento já estava 15\/03\/1992/);
  assert.doesNotMatch(j.reply,/Pendências \(/);
  // Nome distorcido: confirma com candidato, não cria nem abre no chute.
  j=await send({general:true,text:"abre a pasta da Juliana Testi Pereira"});
  assert.equal(j.needsConfirmation,true);
  assert.deepEqual(j.candidates.map(c=>c.nome),["Juliana Teste Pereira"]);
  assert.doesNotMatch(j.reply,/vou criar|Fontes da base/i);
  // Inexistente: não cria sem confirmação; confirmando, cria com nome inteiro.
  j=await send({general:true,text:"cria a pasta de Pessoa Nova Teste"});
  assert.equal(j.needsConfirmation,true); assert.deepEqual(j.candidates,[]);
  clients=(await (await worker.fetch(req("/api/clients"),env)).json()).clients;
  assert.equal(clients.some(c=>c.data.nome==="Pessoa Nova Teste"),false);
  j=await send({general:true,confirmClientId:"0",text:"cria a pasta de Pessoa Nova Teste"});
  assert.ok(j.clientId); assert.match(j.reply,/Criei a pasta/);
  // Sem data no pedido: pergunta só a data; resposta em pedaços por voz
  // ("28" depois "11 de 1981") aplica no cliente aberto e baixa pendência.
  clients=(await (await worker.fetch(req("/api/clients"),env)).json()).clients;
  const marina=clients.find(c=>c.data.nome==="Marina Exemplo da Silva");
  assert.ok(marina); assert.equal(marina.data.nascimento,"");
  assert.ok(marina.pendenciasList.includes("Data de nascimento"));
  j=await send({general:true,text:"atualiza a data de nascimento da Marina Exemplo da Silva"});
  assert.equal(j.clientId,marina.id); assert.match(j.reply,/Qual é a data de nascimento\?/);
  assert.doesNotMatch(j.reply,/Pendências \(/);
  j=await send({clientId:marina.id,voice:true,text:"28"});
  assert.match(j.reply,/Qual é o mês e ano do nascimento\?/);
  j=await send({clientId:marina.id,voice:true,text:"11 de 1981"});
  assert.equal(j.clientId,marina.id); assert.equal(j.openTriage,true);
  assert.match(j.reply,/atualizei data de nascimento para 28\/11\/1981/);
  assert.match(j.reply,/pendência de data de nascimento baixou/);
  clients=(await (await worker.fetch(req("/api/clients"),env)).json()).clients;
  const marinaDepois=clients.find(c=>c.id===marina.id);
  assert.equal(marinaDepois.data.nascimento,"1981-11-28");
  assert.ok(!marinaDepois.pendenciasList.includes("Data de nascimento"));
  // Formato direto ditado também persiste.
  j=await send({clientId:marina.id,voice:true,text:"bota a data de nascimento dela aí 15/03 de 92"});
  assert.match(j.reply,/atualizei data de nascimento para 15\/03\/1992/);
  clients=(await (await worker.fetch(req("/api/clients"),env)).json()).clients;
  assert.equal(clients.find(c=>c.id===marina.id).data.nascimento,"1992-03-15");
  // Saudação no meio: sem reapresentação e sem botão de orientação.
  j=await send({general:true,text:"oi"});
  assert.doesNotMatch(j.reply,/Sou o Michelangelo|Fontes da base/);
  assert.equal(j.canUseAsOrientation,false);
});

test("saudação ao Michelangelo não pergunta criar cliente (novo chat e dentro de cliente)",async()=>{
  const env={DB:fakeDB()};
  const send=async(body)=>{const r=await worker.fetch(req("/api/message",
    {operator:"Cadinho",sessionId:"saudacao-sessao",files:[],voice:true,...body}),env);
    assert.equal(r.status,200); return r.json();};
  const clients=async()=>{const r=await worker.fetch(req("/api/clients"),env);
    return (await r.json()).clients;};
  for(const t of ["Tudo bem, Michelangelo?","Tudo bem Michelangelo","Michelangelo","Cadinho","Allan"]){
    const j=await send({text:t});
    assert.equal(j.needsCreateConfirmation,undefined,t);
    assert.doesNotMatch(j.reply,/Deseja criar um novo cliente/,t);
    assert.equal(j.clientId,null,t);
  }
  const seeded=(await clients()).length;
  // Dentro da conversa de um cliente: responde a saudação, sem criar ninguém.
  let j=await send({text:"Cliente Ana Silva Teste, telefone (81) 93333-3333"});
  const anaId=j.clientId; assert.ok(anaId);
  j=await send({text:"Tudo bem Michelangelo",clientId:anaId});
  assert.equal(j.clientId,anaId);
  assert.equal(j.needsCreateConfirmation,undefined);
  assert.doesNotMatch(j.reply,/Deseja criar um novo cliente/);
  assert.match(j.reply,/Tudo bem/);
  assert.equal((await clients()).length,seeded+1);
  // Só nome real continua perguntando antes de criar.
  j=await send({text:"Bruno Novo Teste"});
  assert.equal(j.needsCreateConfirmation,true);
  assert.equal(j.reply,"Deseja criar um novo cliente?");
  assert.equal((await clients()).length,seeded+1);
});

test("transcrição Whisper no servidor: pt, vocabulário e reserva",async()=>{
  const calls=[];
  const env={DB:fakeDB(),AI:{run:async(model,input)=>{
    calls.push({model,input});
    if(model==="@cf/openai/whisper-large-v3-turbo")return {text:"Tudo bem, Michelangelo?"};
    throw new Error("modelo inesperado");
  }}};
  let r=await worker.fetch(req("/api/transcribe",
    {audio:Buffer.from("audio-falso").toString("base64"),mime:"audio/webm",names:["Juliana Teste Pereira"]}),env);
  assert.equal(r.status,200);
  let j=await r.json();
  assert.equal(j.text,"Tudo bem, Michelangelo?");
  assert.equal(j.model,"@cf/openai/whisper-large-v3-turbo");
  assert.equal(calls[0].input.language,"pt");
  assert.equal(calls[0].input.task,"transcribe");
  assert.match(calls[0].input.initial_prompt,/Michelangelo/);
  assert.match(calls[0].input.initial_prompt,/Juliana Teste Pereira/);
  assert.match(calls[0].input.initial_prompt,/Quinto Andar/);
  // Turbo indisponível: cai no Whisper clássico com bytes.
  const env2={DB:fakeDB(),AI:{run:async(model,input)=>{
    if(model.endsWith("turbo"))throw new Error("indisponível");
    assert.ok(Array.isArray(input.audio));
    return {text:"abre a pasta da Juliana"};
  }}};
  r=await worker.fetch(req("/api/transcribe",
    {audio:Buffer.from("audio-falso").toString("base64"),mime:"audio/webm"}),env2);
  assert.equal(r.status,200);
  j=await r.json();
  assert.equal(j.model,"@cf/openai/whisper");
  assert.equal(j.text,"abre a pasta da Juliana");
});

test("Muse via MODEL_API_KEY tem prioridade e Cloudflare é reserva",async()=>{
  const originalFetch=globalThis.fetch;
  const calls=[];
  try{
    globalThis.fetch=async(url,opts)=>{
      calls.push({url,opts});
      return new Response(JSON.stringify({
        model:"muse-spark-1.3",
        choices:[{message:{content:"Resposta do Muse."}}],
        usage:{prompt_tokens:10,completion_tokens:5},
      }),{status:200,headers:{"content-type":"application/json"}});
    };
    let cfCalled=false;
    const env={MODEL_API_KEY:"chave-de-teste-nao-real",
      AI:{run:async()=>{cfCalled=true;return {response:"Cloudflare"};}}};
    let r=await runAi(env,{important:true,maxTokens:220,temperature:0.2,
      messages:[{role:"user",content:"oi"}]});
    assert.equal(r.text,"Resposta do Muse.");
    assert.equal(r.usage.provider,"meta-model-api");
    assert.equal(r.usage.model,"muse-spark-1.3");
    assert.equal(cfCalled,false);
    assert.equal(calls[0].url,"https://api.meta.ai/v1/chat/completions");
    assert.equal(calls[0].opts.headers.authorization,"Bearer chave-de-teste-nao-real");
    const body=JSON.parse(calls[0].opts.body);
    assert.equal(body.model,"muse-spark-1.3");
    assert.equal(body.reasoning_effort,"low");
    assert.ok(body.max_tokens>220);
    assert.ok(!JSON.stringify(r).includes("chave-de-teste-nao-real"));
    // Meta fora do ar/erro: cai no Workers AI, sem vazar a chave.
    globalThis.fetch=async()=>new Response("erro",{status:503});
    r=await runAi(env,{important:false,messages:[{role:"user",content:"oi"}]});
    assert.equal(r.text,"Cloudflare");
    assert.equal(r.usage.provider,"cloudflare-workers-ai");
    assert.equal(cfCalled,true);
    // Sem secret: nem chama a Meta.
    let fetchCalled=false;
    globalThis.fetch=async()=>{fetchCalled=true;throw new Error("não chamar");};
    r=await runAi({AI:env.AI},{messages:[{role:"user",content:"oi"}]});
    assert.equal(r.text,"Cloudflare");
    assert.equal(fetchCalled,false);
  }finally{ globalThis.fetch=originalFetch; }
});

test("simulação fictícia de atualização autônoma não toca base real nem Help Card",async()=>{
  const env={DB:fakeDB()};
  let r=await worker.fetch(req("/api/simulate-rate-update",{action:"run"}),env);
  assert.equal(r.status,200);
  let j=await r.json();
  assert.equal(j.fictional,true);
  assert.match(j.notice,/TESTE\/FICTÍCIO/);
  assert.equal(j.change.before,10); assert.equal(j.change.after,9.75);
  assert.equal(j.testBase.realKnowledgeChanged,false);
  assert.equal(j.testBase.helpCardChanged,false);
  assert.match(j.reply,/10,00% a\.a\. para 9,75% a\.a\./);
  assert.match(j.reply,/sem nenhuma alteração/);
  r=await worker.fetch(req("/api/simulate-rate-update",{action:"reset"}),env);
  j=await r.json(); assert.equal(j.reset,true); assert.match(j.reply,/limpo/);
  // Comando no chat geral também dispara (e limpar reverte).
  r=await worker.fetch(req("/api/general-message",{text:"simular atualização fictícia de taxa"}),env);
  j=await r.json(); assert.equal(j.mode,"fictional-simulation");
  assert.match(j.reply,/TESTE\/FICTÍCIO/);
  assert.match(HTML,/Simular atualização fictícia/);
  assert.match(HTML,/simulate-rate-update/);
});

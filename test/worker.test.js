import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { HTML } from "../src/ui.js";

// D1 simulado em memória, começando SEM tabelas (reproduz o deploy real).
function fakeDB(){
  const tables={}; let seq={clients:0,messages:0,attachments:0};
  const stmt=sql=>({
    sql, args:[],
    bind(...a){this.args=a;return this;},
    async run(){
      if(/^CREATE (TABLE|INDEX)/.test(sql)){
        const m=sql.match(/CREATE TABLE IF NOT EXISTS (\w+)/); if(m&&!tables[m[1]])tables[m[1]]=[];
        return {meta:{last_row_id:0}};
      }
      let m=sql.match(/INSERT INTO (\w+)\(([^)]+)\)/);
      if(m){const cols=m[2].split(",");const row={id:++seq[m[1]]};
        cols.forEach((c,i)=>row[c.trim()]=this.args[i]);tables[m[1]].push(row);
        return {meta:{last_row_id:row.id}};}
      m=sql.match(/UPDATE clients SET data=\?/);
      if(m){const row=tables.clients.find(r=>r.id===this.args[1]);row.data=this.args[0];return {meta:{}};}
      throw new Error("SQL não simulado: "+sql);
    },
    async all(){
      if(/COUNT\(\*\)/.test(sql))return {results:[{n:tables.clients.length}]};
      if(/FROM clients/.test(sql))return {results:[...tables.clients].reverse().map(r=>({id:r.id,data:r.data}))};
      if(/FROM messages/.test(sql))return {results:tables.messages.filter(r=>r.client_id===this.args[0])};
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
  assert.match((await r.json()).text,/Recebi tudo o que faltava/);

  // Cliente inexistente não finge salvar.
  r=await worker.fetch(req("/api/clients/999/save",{data}),env);
  assert.equal(r.status,404);
});

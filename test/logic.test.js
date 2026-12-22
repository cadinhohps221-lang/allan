import test from "node:test";
import assert from "node:assert/strict";
import { extract, classifyDoc, correlate, emptyClient, pendencias, normalizeClientData, progress, ficha, whatsappMsg , parseBirthDate } from "../src/logic.js";

test("extrai texto escrito da Juliana fictícia",()=>{
  const f=extract("Cliente Juliana Teste Pereira, CPF 11111111111, nascimento 15/03/1992, telefone (81) 91111-1111, e-mail juliana.teste@exemplo.com. Casada, só ela compõe renda, renda CLT de R$ 12000. Quer imóvel em Paulista/PE de R$ 450000, entrada de R$ 110000, saldo de FGTS R$ 60000, prazo pretendido de 420 meses. Indicação de corretor, não é Quinto Andar. Banco pretendido: Itaú.");
  assert.equal(f.nome,"Juliana Teste Pereira"); assert.equal(f.cpf,"11111111111");
  assert.equal(f.nascimento,"1992-03-15"); assert.equal(f.renda,"12000");
  assert.equal(f.valorImovel,"450000"); assert.equal(f.fgts,"60000"); assert.equal(f.banco,"Itaú");
});
test("entende ditado por extenso sem inventar telefone incompleto",()=>{
  const f=extract("Complemento do Rafael Teste da Silva: CPF zero zero zero zero zero zero zero zero zero zero, nascimento um de janeiro de mil novecentos e noventa, telefone oito um nove mil, e-mail rafael ponto teste arroba exemplo ponto com. Origem Instagram direto, sem corretor, não é Quinto Andar. Saldo de FGTS quarenta e cinco mil reais. Banco pretendido: Caixa.");
  assert.equal(f.nascimento,"1990-01-01"); assert.equal(f.email,"rafael.teste@exemplo.com");
  assert.equal(f.fgts,"45000"); assert.equal(f.banco,"Caixa"); assert.equal(f.telefone,undefined); assert.equal(f.cpf,undefined);
});
test("classifica documentos e correlaciona sem duplicar",()=>{
  assert.equal(classifyDoc("02-comprovante-residencia.pdf",""),"residencia");
  assert.equal(classifyDoc("doc.pdf","CERTIDAO DE ESTADO CIVIL"),"estadoCivilDoc");
  const c={id:5,data:{...emptyClient(),nome:"Juliana Teste Pereira",cpf:"11111111111"}};
  assert.equal(correlate([c],{nome:"Juliana Pereira"},"").status,"linked");
  assert.equal(correlate([c],{nome:"Outra Pessoa"},"").status,"new");
  assert.ok(pendencias(emptyClient()).length>10);
});

test("normaliza edição manual formatada e recalcula pendências",()=>{
  const d=normalizeClientData({...emptyClient(),nome:"Juliana Teste Pereira",cpf:"111.111.111-11",
    nascimento:"15/03/1992",telefone:"(81) 91111-1111",renda:"R$ 12.000",prazo:"420 meses"});
  assert.equal(d.cpf,"11111111111"); assert.equal(d.nascimento,"1992-03-15");
  assert.equal(d.renda,"12000"); assert.equal(d.prazo,"420");
  assert.ok(!pendencias(d).some(p=>/CPF confirmado|Renda relatada|Prazo pretendido/.test(p)));
  assert.ok(progress(d)>0);
});

test("ficha CRM CB e mensagem WhatsApp em lista numerada, sem inventar",()=>{
  const d=normalizeClientData({...emptyClient(),nome:"Juliana Teste Pereira",cpf:"11111111111",
    telefone:"81911111111",email:"juliana.teste@exemplo.com",renda:"12000",tipoRenda:"CLT",
    cidade:"Paulista/PE",valorImovel:"450000",entrada:"110000",fgts:"60000",prazo:"420",banco:"Itaú"});
  const f=ficha(d);
  assert.match(f,/^FICHA CRM CB/m); assert.match(f,/1\. Cliente: Juliana Teste Pereira/);
  assert.match(f,/9\. Renda relatada: R\$\s12\.000 \(CLT\)/);
  assert.match(f,/10\. Imóvel: Paulista\/PE — R\$\s450\.000/);
  assert.match(f,/Pendências \(\d+\):\n1\. /);
  const w=whatsappMsg(d);
  assert.match(w,/^Olá, Juliana!/); assert.match(w,/\n1\. /); assert.match(w,/Pode me enviar por aqui/);
  const full={...d,origem:"WhatsApp",quintoAndar:"Não",estadoCivil:"Casado(a)",
    composicaoRenda:"Só o 1º proponente",nascimento:"1992-03-15",
    docs:d.docs.map(x=>({...x,done:true}))};
  assert.match(ficha(full),/Pendências: nenhuma ✓/);
  assert.match(whatsappMsg(full),/Recebi tudo o que faltava/);
  assert.match(whatsappMsg(full),/\n1\. Documentos e informações recebidos\./);
  assert.match(whatsappMsg(full),/\n2\. Vou conferir/);
  assert.match(whatsappMsg(full),/\n3\. Te retorno/);
});

import { detectIntent, isExplicitAllClientsQuestion, isDynamicQuestion, dynamicAnswer, analystReply, clientsOverview,
  divergences, nextQuestion, validateAiText, phaseOf, isGreeting, isGeneralKnowledgeQuestion, classifyContext, isConversationalGeneral, generalFallbackReply, validateGeneralAiText, greetingReply, parseClientFolderCommand, parseClientFieldUpdate, matchClientByName, shortSpokenReply, needsKnowledge, parseOnlyName } from "../src/logic.js";

test("intenção: status, ficha, WhatsApp, lista e regra dinâmica",()=>{
  assert.equal(detectIntent("como está a Juliana?"),"status");
  assert.equal(detectIntent("prepara a ficha do CRM CB da Juliana"),"ficha");
  assert.equal(detectIntent("monta a mensagem de WhatsApp pra ela"),"whatsapp");
  assert.equal(detectIntent("quais clientes ainda têm pendência?"),"list");
  assert.equal(detectIntent("quais são as pendências desse cliente?",false,"Juliana Teste Pereira"),"status");
  assert.equal(detectIntent("quais documentos faltam?",false,"Juliana Teste Pereira"),"status");
  assert.equal(detectIntent("quais são as pendências de todos os clientes?",false,"Juliana Teste Pereira"),"list");
  assert.ok(isExplicitAllClientsQuestion("me mostra as pendências de todos"));
  assert.equal(isExplicitAllClientsQuestion("quais são as pendências dele?"),false);
  assert.equal(detectIntent("qual a taxa e a parcela dela?"),"dynamic");
  assert.equal(detectIntent("pode usar o FGTS nesse caso?"),"dynamic");
  assert.equal(detectIntent("prazo pretendido de 420 meses"),"info");
  assert.ok(isDynamicQuestion("ela vai ser aprovada no MCMV?"));
  assert.ok(isDynamicQuestion("como usar o fgts"));
  assert.equal(detectIntent("como usar o fgts"),"dynamic");
  assert.ok(isGreeting("olá"));
  for(const q of ["olá","como usar o fgts","qual banco aceita autônomo?","quais documentos precisa para financiar?"])
    assert.ok(isGeneralKnowledgeQuestion(q,extract(q)),q);
  assert.equal(isGeneralKnowledgeQuestion("Cliente Ana Silva Teste, telefone (81) 93333-3333, pode usar o FGTS?",
    extract("Cliente Ana Silva Teste, telefone (81) 93333-3333, pode usar o FGTS?")),false);
  assert.equal(isGeneralKnowledgeQuestion("saldo de FGTS R$ 60000",extract("saldo de FGTS R$ 60000")),false);
  assert.equal(classifyContext({text:"olá",fields:{}}).context,"general");
  assert.ok(isConversationalGeneral("olá, você está funcionando?"));
  assert.equal(classifyContext({text:"olá, você está funcionando?",fields:extract("olá, você está funcionando?")}).context,"general");
  assert.ok(isConversationalGeneral("me ajuda a organizar minhas tarefas"));
  assert.doesNotMatch(generalFallbackReply("olá","Cadinho",5),/Sou o Michelangelo/);
  assert.match(generalFallbackReply("olá","Cadinho",5),/Cadinho/);
  assert.match(generalFallbackReply("você está funcionando?","Cadinho"),/Tô funcionando sim, Cadinho/);
  assert.equal(generalFallbackReply("obrigado","Cadinho"),"Boa, Cadinho. Tamo junto.");
  assert.doesNotMatch(generalFallbackReply("olá, você está funcionando?"),/Não localizado nas fontes atuais|como posso ajud|primeira coisa|prazer trabalhar/i);
  assert.equal(validateGeneralAiText("Qual é a primeira coisa que você precisa resolver ou discutir hoje?"),"");
  assert.equal(validateGeneralAiText("É um prazer trabalhar com você."),"");
  assert.equal(validateGeneralAiText("De nada! Estou aqui para te ajudar no que precisar."),"");
  assert.equal(validateGeneralAiText("E aí, Cadinho! Como posso te ajudar hoje?"),"");
  assert.equal(classifyContext({text:"como usar o fgts",fields:extract("como usar o fgts")}).context,"general");
  assert.equal(classifyContext({text:"Cliente Ana Silva Teste, telefone (81) 93333-3333",
    fields:extract("Cliente Ana Silva Teste, telefone (81) 93333-3333")}).context,"client");
  assert.equal(classifyContext({text:"renda CLT de R$ 7000",fields:extract("renda CLT de R$ 7000")}).context,"doubt");
  assert.equal(classifyContext({text:"e ele pode usar o FGTS?",fields:{}}).context,"doubt");
  assert.equal(classifyContext({text:"como está a Juliana?",fields:{}}).context,"client");
  assert.match(dynamicAnswer({banco:"Itaú"}),/não localizado nas fontes atuais/);
  assert.match(dynamicAnswer({banco:"Itaú"}),/Help Card atual/);
});

test("resposta do analista: estrutura Agilizar, numerada, uma pergunta só",()=>{
  const d={...emptyClient(),nome:"Marina Exemplo da Silva",origem:"Indicação de corretor",
    renda:"11000",tipoRenda:"CLT",cidade:"Recife/PE",valorImovel:"500000"};
  const r=analystReply({data:d,action:"cliente novo criado."});
  assert.match(r,/Situação atual: Marina Exemplo da Silva • fase: Triagem/);
  assert.match(r,/O que já está ok:\n1\. Cliente/);
  assert.match(r,/Renda relatada: R\$\s11\.000 \(CLT\) — a conferir em documento/);
  assert.match(r,/Pendências \(\d+\):\n1\. /);
  assert.match(r,/Próximo passo:/);
  // Indicação de corretor sem confirmar Quinto Andar = pergunta que destrava.
  assert.match(r,/Pergunta para destravar: É cliente de indicação Quinto Andar\?/);
  assert.equal((r.match(/Pergunta para destravar/g)||[]).length,1);
  assert.equal(phaseOf({...d,docs:d.docs.map(x=>({...x,done:true}))}),"Triagem");
});

test("divergência documento x cadastro é apontada; igual não aponta",()=>{
  const before={...emptyClient(),nome:"Juliana Teste Pereira",renda:"12000",cpf:"11111111111"};
  const divs=divergences(before,{renda:"15000",cpf:"11111111111"},"documento");
  assert.equal(divs.length,1);
  assert.match(divs[0],/Renda relatada: estava “12000”, chegou “15000” \(documento\)\. Documento prevalece/);
  assert.equal(nextQuestion({...before,quintoAndar:"Não",telefone:"81911111111",origem:"WhatsApp",
    composicaoRenda:"Só o 1º proponente",cidade:"Paulista/PE",valorImovel:"450000",entrada:"110000",banco:"Itaú"}),
    "Consegue enviar: Documento de identificação e CPF?");
});

test("validação da IA: descarta taxa/promessa/valor inventado, aceita leitura curta",()=>{
  const d={renda:"12000",valorImovel:"450000",entrada:"110000",fgts:"60000"};
  assert.equal(validateAiText("A taxa fica em 9,99% ao ano.",d),"");
  assert.equal(validateAiText("Pode ficar tranquilo, aprovação garantida.",d),"");
  assert.equal(validateAiText("A parcela fica em R$ 3.200 por mês.",d),"");
  assert.match(validateAiText("Renda relatada de R$ 12.000 ainda precisa de comprovante.",d),/comprovante/);
  assert.match(clientsOverview([{data:{...emptyClient(),nome:"A Teste"},progress:50,pendencias:3}]),
    /1\. A Teste — 50% • 3 pendência\(s\)/);
});


test("regressão Michelangelo: saudação, pasta, atualizar campo e voz curta",()=>{
  assert.doesNotMatch(greetingReply("oi","Cadinho",9),/Sou o Michelangelo/);
  assert.equal(validateGeneralAiText("Oi, Cadinho. Sou o Michelangelo.","oi"),"");
  assert.deepEqual(parseClientFolderCommand("abre a pasta do Maurício de Sá"),{action:"open",name:"Maurício de Sá"});
  assert.equal(parseClientFolderCommand("como organizar a pasta do cliente?"),null);
  assert.equal(needsKnowledge("abre a pasta do Maurício de Sá"),false);
  assert.equal(needsKnowledge("como organizar a pasta do cliente?"),true);
  // Formatos reais ditados pelo Cadinho (regressão Maurício, sem usar o real)
  for(const t of ["28/11 de 1981","28/11 de 81","28-11-1981","28.11.1981","28 11 1981","1981-11-28","28 de novembro de 1981","vinte e oito de novembro de mil novecentos e oitenta e um"])
    assert.equal(parseBirthDate(t),"1981-11-28",t);
  assert.equal(parseClientFieldUpdate("bota a data de nascimento dele aí 28/11 de 81").value,"1981-11-28");
  assert.equal(parseClientFieldUpdate("atualiza a data de nascimento dele para 28/11 de 1981").value,"1981-11-28");
  assert.equal(parseClientFieldUpdate("atualiza a data de nascimento de Maurício").missingValue,true);
  const clients=[{id:1,data:{...emptyClient(),nome:"Maurício Miranda Sá"}},
                 {id:2,data:{...emptyClient(),nome:"Juliana Teste Pereira"}}];
  assert.equal(matchClientByName(clients,"Maurício de Sá").client.id,1); // sem truncar, correlaciona
  assert.equal(matchClientByName(clients,"Mauricio Mirada Sa").status,"doubt"); // distorcido confirma
  assert.equal(matchClientByName(clients,"Pessoa Inexistente").status,"none");
  const up=parseClientFieldUpdate("abre a conversa da Juliana Teste Pereira e atualiza a data de nascimento para 15/03/1992");
  assert.equal(up.field,"nascimento"); assert.equal(up.value,"1992-03-15");
  assert.equal(parseClientFieldUpdate("atualiza a data de nascimento").missingValue,true);
  const full="Situação atual: Juliana\n\nPendências (3):\n1. CPF\n2. Telefone\n3. E-mail\n\nPróximo passo: cobrar";
  const spoken=shortSpokenReply(full,"quais são as pendências?");
  assert.doesNotMatch(spoken,/CPF|Telefone|E-mail/);
  assert.match(spoken,/lista escrita na tela/);
  assert.match(shortSpokenReply(full,"lê as pendências"),/CPF; Telefone; E-mail/);
});

test("saudação ao Michelangelo/operador nunca é só-nome de cliente",()=>{
  for(const t of ["Tudo bem, Michelangelo?","Tudo bem Michelangelo","Michelangelo","Oi Michelangelo",
    "Michelangelo, tudo bem?","Cadinho","Allan","Tudo bem, Cadinho?","Bom dia, Allan"]){
    assert.equal(parseOnlyName(t),"",t);
    assert.equal(classifyContext({text:t,fields:extract(t)}).context,"general",t);
  }
  // Só nome real continua pedindo confirmação; nome composto com Allan também.
  assert.equal(parseOnlyName("Carlos Novo Teste"),"Carlos Novo Teste");
  assert.equal(parseOnlyName("Allan Silva Teste"),"Allan Silva Teste");
  assert.equal(classifyContext({text:"Carlos Novo Teste",fields:{}}).context,"client");
  // Chamar o Michelangelo para comando/consulta de cliente não vira papo geral.
  assert.equal(classifyContext({text:"Michelangelo, quais pendências da Juliana?",fields:{}}).context,"client");
  assert.equal(classifyContext({text:"Michelangelo, abre a pasta da Juliana Teste Pereira",fields:{}}).context,"client");
});

test("Bruno fictício: lote de PDFs extrai composição, renda, cidade e prazo",()=>{
  const f=extract([
    "CERTIDAO DE ESTADO CIVIL - FICTICIA Cliente: Bruno Teste Ficticio Estado civil: Solteiro Composicao de renda: somente Bruno compoe renda",
    "COMPROVANTES DE RENDA - FICTICIOS Cliente: Bruno Teste Ficticio Renda mensal CLT: R$ 9500",
    "DADOS DO IMOVEL Cliente: Bruno Teste Ficticio Cidade do imovel: Recife/PE Valor do imovel: R$ 520000 Entrada informada: R$ 130000",
    "ORIGEM CONFIRMADA Cliente: Bruno Teste Ficticio Origem: WhatsApp direto Corretor: sem corretor Quinto Andar: nao Banco pretendido: Caixa Prazo pretendido: 360 meses Telefone: (81) 92222-2222 E-mail: bruno.teste@exemplo.com",
  ].join("\n"));
  assert.equal(f.nome,"Bruno Teste Ficticio");
  assert.equal(f.composicaoRenda,"Só o 1º proponente");
  assert.equal(f.renda,"9500"); assert.equal(f.cidade,"Recife");
  assert.equal(f.valorImovel,"520000"); assert.equal(f.prazo,"360");
  assert.equal(f.quintoAndar,"Não"); assert.equal(f.corretor,"Sem corretor");
  assert.equal(f.telefone,"81922222222");
});

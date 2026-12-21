// Lógica determinística do Analista de Processos (sem dependências).
export const DOCS = [
  ["identificacao", "Documento de identificação e CPF"],
  ["residencia", "Comprovante de residência"],
  ["estadoCivilDoc", "Certidão de estado civil e dados do cônjuge"],
  ["rendaDoc", "Comprovantes de renda"],
  ["fgtsDoc", "CTPS digital e extrato do FGTS"],
  ["imovelDoc", "Dados do imóvel, matrícula e vendedor"],
  ["origemDoc", "Corretor/origem completa confirmada"],
];
export const emptyClient = () => ({
  nome:"", cpf:"", nascimento:"", telefone:"", email:"", origem:"", corretor:"",
  quintoAndar:"", estadoCivil:"", composicaoRenda:"", conjugeRenda:"", renda:"",
  tipoRenda:"", cidade:"", valorImovel:"", entrada:"", fgts:"", prazo:"", banco:"",
  observacoes:"", isExample:false,
  docs: DOCS.map(([id,title])=>({id,title,done:false})),
});
export const norm = s => String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const digits = s => String(s||"").replace(/\D/g,"");

const UNITS={zero:0,um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10,onze:11,doze:12,treze:13,quatorze:14,catorze:14,quinze:15,dezesseis:16,dezessete:17,dezoito:18,dezenove:19};
const TENS={vinte:20,trinta:30,quarenta:40,cinquenta:50,sessenta:60,setenta:70,oitenta:80,noventa:90};
const HUNDREDS={cem:100,cento:100,duzentos:200,trezentos:300,quatrocentos:400,quinhentos:500,seiscentos:600,setecentos:700,oitocentos:800,novecentos:900};
export function wordsToNumber(text){
  const toks=norm(text).replace(/[^a-z ]/g," ").split(/\s+/).filter(t=>t&&t!=="e");
  if(!toks.length) return null;
  let total=0,current=0,seen=false;
  for(const t of toks){
    if(t in UNITS){current+=UNITS[t];seen=true;}
    else if(t in TENS){current+=TENS[t];seen=true;}
    else if(t in HUNDREDS){current+=HUNDREDS[t];seen=true;}
    else if(t==="mil"){current=(current||1)*1000;total+=current;current=0;seen=true;}
    else if(t==="milhao"||t==="milhoes"){current=(current||1)*1000000;total+=current;current=0;seen=true;}
    else return null;
  }
  return seen?total+current:null;
}
function spokenDigits(text){
  const toks=norm(text).split(/[^a-z0-9]+/).filter(Boolean); let out="";
  for(const t of toks){ if(/^\d+$/.test(t)) out+=t; else if(t in UNITS&&UNITS[t]<10) out+=UNITS[t]; }
  return out;
}
function moneyAfter(text, labels){
  const n=norm(text);
  for(const label of labels){
    const i=n.indexOf(label); if(i<0) continue;
    const seg=text.slice(i+label.length,i+label.length+90);
    const m=seg.match(/r\$\s*([\d.]+(?:,\d{1,2})?)/i)||seg.match(/\b(\d{3,}(?:\.\d{3})*)\b/);
    if(m) return digits(m[1].split(",")[0]);
    const w=seg.match(/([a-záéíóúâêôãõç ]+?)(?:\s+reais|\s+mil\b|,|\.|$)/i);
    if(w){ const v=wordsToNumber(w[1].trim()+" "+( /mil\b/i.test(seg.slice(w.index||0,(w.index||0)+w[0].length+5))?"mil":"")); if(v) return String(v); }
    const words=norm(seg).match(/((?:[a-z]+ )*(?:mil|milhao|milhoes)(?: [a-z]+)*)/);
    if(words){ const v=wordsToNumber(words[1]); if(v) return String(v); }
  }
  return "";
}
const MONTHS={janeiro:1,fevereiro:2,marco:3,abril:4,maio:5,junho:6,julho:7,agosto:8,setembro:9,outubro:10,novembro:11,dezembro:12};
export function extract(textRaw){
  const text=String(textRaw||""); const n=norm(text); const out={};
  // e-mail ditado
  const em=text.match(/[\w.+-]+@[\w-]+\.[\w.]+/);
  if(em) out.email=em[0].toLowerCase();
  else { const m=n.match(/e-?mail[:\s]+([a-z0-9 ]+?)\s+arroba\s+([a-z0-9 ]+?)(?:\.|,|$)/);
    if(m) out.email=(m[1].trim().replace(/\s+ponto\s+/g,".").replace(/\s+/g,"")+"@"+m[2].trim().replace(/\s+ponto\s+/g,".").replace(/\s+/g,"")); }
  // CPF
  let m=text.match(/cpf[:\s]*([\d.\- ]{11,20})/i);
  if(m&&digits(m[1]).length===11) out.cpf=digits(m[1]);
  else { m=n.match(/cpf[:\s]+([a-z0-9 .\-]+?)(?:,|nascimento|telefone|e-?mail|$)/);
    if(m&&spokenDigits(m[1]).length===11) out.cpf=spokenDigits(m[1]); }
  // telefone
  m=text.match(/(?:telefone|whatsapp|celular)[:\s]*(\(?\d{2}\)?\s*9?\d{4}[- ]?\d{4})/i);
  if(m&&digits(m[1]).length>=10) out.telefone=digits(m[1]);
  else { m=n.match(/(?:telefone|whatsapp|celular)[:\s]+([a-z0-9 .\-]+?)(?:,|e-?mail|origem|$)/);
    if(m){ const d=spokenDigits(m[1]); if(d.length>=10&&d.length<=11) out.telefone=d; } }
  // nascimento
  m=text.match(/nascimento[:\s]*(\d{2})\/(\d{2})\/(\d{4})/i);
  if(m) out.nascimento=`${m[3]}-${m[2]}-${m[1]}`;
  else { m=n.match(/nascimento[:\s]+([a-z ]+?)\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+([a-z ]+?)(?:,|$)/);
    if(m){ const d=wordsToNumber(m[1]), y=wordsToNumber(m[3]); if(d&&y) out.nascimento=`${y}-${String(MONTHS[m[2]]).padStart(2,"0")}-${String(d).padStart(2,"0")}`; } }
  // nome
  m=text.match(/(?:cliente|complemento do|complemento da|nome)[:\s]+([A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç]+(?:\s+(?:de|da|do|das|dos|[A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç]+)){1,5})/i);
  if(m) out.nome=m[1].replace(/\s+(cpf|telefone|nascimento)$/i,"").trim();
  if(/whatsapp/.test(n)&&/chegou|origem/.test(n)) out.origem="WhatsApp";
  if(/instagram/.test(n)) out.origem="Instagram";
  if(/indicacao de corretor|indicação de corretor/.test(n)) out.origem="Indicação de corretor";
  if(/nao e quinto andar|não é quinto andar|sem quinto andar/.test(n)) out.quintoAndar="Não";
  else if(/quinto andar|5 andar/.test(n)) out.quintoAndar="Sim";
  if(/sem corretor|instagram direto|whatsapp direto/.test(n)) out.corretor="Sem corretor";
  m=text.match(/corretor[:\s]+([A-ZÁÉÍÓÚ][\wÁÉÍÓÚáéíóú]+(?:\s+[A-ZÁÉÍÓÚ][\wÁÉÍÓÚáéíóú]+){0,3})/);
  if(m&&!/sem/i.test(m[1])) out.corretor=m[1].trim();
  if(/\bsolteir[oa]\b/.test(n)){out.estadoCivil="Solteiro(a)";out.conjugeRenda="Não se aplica";}
  if(/\bcasad[oa]\b/.test(n)) out.estadoCivil="Casado(a)";
  if(/so (ele|ela|o primeiro|a primeira) compoe|somente (ele|ela) compoe|so o 1/.test(n)) out.composicaoRenda="Só o 1º proponente";
  if(/conjuge nao compoe|marido nao compoe|esposa nao compoe/.test(n)) out.conjugeRenda="Não";
  if(/\bclt\b/.test(n)) out.tipoRenda="CLT";
  else if(/autonom|mei|empresari/.test(n)) out.tipoRenda="Autônomo/MEI";
  out.renda=moneyAfter(text,["renda clt de","renda de","renda:","renda"])||out.renda;
  out.valorImovel=moneyAfter(text,["valor do imovel","imovel de","imóvel de","imovel:","imóvel:"])||out.valorImovel;
  if(!out.valorImovel){ const mm=text.match(/im[óo]vel em[^.]*?de\s*r\$\s*([\d.]+)/i); if(mm) out.valorImovel=digits(mm[1]); }
  out.entrada=moneyAfter(text,["entrada de","entrada:","entrada"])||out.entrada;
  out.fgts=moneyAfter(text,["saldo de fgts","fgts de","fgts:","fgts"])||out.fgts;
  m=n.match(/prazo(?: pretendido)?(?: de)?\s+(\d{2,3})\s*meses/);
  if(m) out.prazo=m[1];
  else { m=n.match(/prazo(?: pretendido)?(?: de)?\s+([a-z ]+?)\s+meses/); if(m){const v=wordsToNumber(m[1]); if(v) out.prazo=String(v);} }
  m=text.match(/(?:imóvel|imovel) em\s+([A-ZÁÉÍÓÚ][\wÁÉÍÓÚáéíóú ]+?)(?:\/|\s+de\s+r\$|,|\.)/i);
  if(m) out.cidade=m[1].trim();
  m=n.match(/banco(?: pretendido)?[:\s]+(caixa|itau|inter|bradesco|santander|banco do brasil|brb)/);
  if(m) out.banco={caixa:"Caixa",itau:"Itaú",inter:"Inter",bradesco:"Bradesco",santander:"Santander","banco do brasil":"Banco do Brasil",brb:"BRB"}[m[1]];
  for(const k of Object.keys(out)) if(out[k]===""||out[k]==null) delete out[k];
  return out;
}
export function classifyDoc(name, text=""){
  // Nome do arquivo manda primeiro: um comprovante de residência que cita o CPF
  // no conteúdo não pode virar "identificação".
  const rules=[
    ["origemDoc",/origem confirmada|origem-confirmada|corretor.*confirmad|indicacao confirmada/],
    ["residencia",/residencia|endereco|conta de (luz|agua|energia)/],
    ["estadoCivilDoc",/certidao|estado civil|casamento/],
    ["rendaDoc",/comprovantes?-renda|comprovante.*renda|holerite|contracheque|declaracao.*renda/],
    ["fgtsDoc",/ctps|fgts|carteira de trabalho/],
    ["imovelDoc",/matricula|imovel|vendedor|escritura/],
    ["identificacao",/identifica|\bcpf\b|\brg\b|cnh|habilitacao/],
  ];
  for(const source of [norm(name), norm(text.slice(0,4000))])
    for(const [id,re] of rules) if(re.test(source)) return id;
  return "";
}
export function pendencias(d){
  const p=[];
  const need=[[d.nome,"Nome completo do 1º proponente"],[d.cpf&&d.cpf.length===11,"CPF confirmado em documento (11 dígitos)"],
   [d.nascimento,"Data de nascimento"],[d.telefone,"Telefone/WhatsApp do cliente"],[d.email,"E-mail do cliente"],
   [d.origem,"Origem do cliente"],[d.quintoAndar,"Confirmar se é Quinto Andar"],[d.estadoCivil,"Estado civil"],
   [d.composicaoRenda,"Composição de renda"],[d.renda,"Renda relatada"],[d.cidade&&d.valorImovel,"Cidade e valor do imóvel"],
   [d.entrada,"Entrada informada"],[d.fgts,"Saldo de FGTS que pretende usar"],[d.prazo,"Prazo pretendido"],[d.banco,"Banco/produto a definir"]];
  for(const [ok,label] of need) if(!ok) p.push(label);
  for(const doc of d.docs||[]) if(!doc.done) p.push(doc.title);
  return p;
}
export function progress(d){ const total=15+(d.docs?.length||7); return Math.round((total-pendencias(d).length)/total*100); }
// Normaliza dados editados manualmente na Triagem (ou vindos da tela) para o
// mesmo formato da extração: CPF/telefone só dígitos, valores só dígitos,
// nascimento dd/mm/aaaa -> aaaa-mm-dd. Sem isso, CPF formatado
// (111.111.111-11) nunca baixava a pendência e "R$ 12.000" virava 12.
export function normalizeClientData(input){
  const d={...emptyClient(),...(input&&typeof input==="object"?input:{})};
  for(const k of Object.keys(emptyClient())) if(k!=="docs"&&k!=="isExample") d[k]=String(d[k]??"").trim();
  d.cpf=digits(d.cpf); d.telefone=digits(d.telefone);
  for(const k of ["renda","valorImovel","entrada","fgts","prazo"]) d[k]=digits(String(d[k]).split(",")[0]);
  const m=d.nascimento.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if(m) d.nascimento=`${m[3]}-${m[2]}-${m[1]}`;
  d.email=d.email.toLowerCase();
  const base=emptyClient().docs;
  d.docs=base.map(b=>{const found=(Array.isArray(input?.docs)?input.docs:[]).find(x=>x&&x.id===b.id);
    return {id:b.id,title:b.title,done:!!found?.done};});
  d.isExample=!!input?.isExample;
  return d;
}
export function correlate(clients, fields, text){
  const scored=clients.map(c=>{
    const d=c.data; let score=0; const why=[];
    if(fields.cpf&&d.cpf&&fields.cpf===d.cpf){score+=100;why.push("CPF");}
    if(fields.email&&d.email&&norm(fields.email)===norm(d.email)){score+=80;why.push("e-mail");}
    if(fields.telefone&&d.telefone&&digits(fields.telefone)===digits(d.telefone)){score+=80;why.push("telefone");}
    const name=norm(fields.nome||""); const dn=norm(d.nome||"");
    if(name&&dn&&name===dn){score+=70;why.push("nome completo");}
    else if(name&&dn){ const a=name.split(" "),b=dn.split(" ");
      if(a[0]===b[0]&&a[a.length-1]===b[b.length-1]){score+=45;why.push("primeiro e último nome");} }
    if(!fields.nome&&dn&&norm(text).includes(dn)){score+=70;why.push("nome no texto");}
    return {client:c,score,why};
  }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
  if(!scored.length) return {status:"new"};
  if(scored.length>1&&scored[0].score-scored[1].score<30) return {status:"doubt",candidates:scored.slice(0,3)};
  if(scored[0].score<45) return {status:"doubt",candidates:scored.slice(0,3)};
  // CPF divergente de cliente identificado por outro sinal = dúvida
  if(fields.cpf&&scored[0].client.data.cpf&&fields.cpf!==scored[0].client.data.cpf)
    return {status:"doubt",candidates:scored.slice(0,3),reason:"CPF diferente do cadastro"};
  return {status:"linked",client:scored[0].client,why:scored[0].why};
}
export const money=v=>v?Number(v).toLocaleString("pt-BR",{style:"currency",currency:"BRL",maximumFractionDigits:0}):"não localizado";
export function ficha(d){
  const p=pendencias(d);
  const lines=["FICHA CRM CB — conferir antes de lançar",
   `1. Cliente: ${d.nome||"não localizado"}`,
   `2. CPF: ${d.cpf||"não localizado"}`,
   `3. Nascimento: ${d.nascimento||"não localizado"}`,
   `4. Telefone/WhatsApp: ${d.telefone||"não localizado"}`,
   `5. E-mail: ${d.email||"não localizado"}`,
   `6. Origem: ${d.origem||"não localizado"} | Quinto Andar: ${d.quintoAndar||"a confirmar"} | Corretor: ${d.corretor||"não localizado"}`,
   `7. Estado civil: ${d.estadoCivil||"não localizado"}`,
   `8. Composição de renda: ${d.composicaoRenda||"a confirmar"}`,
   `9. Renda relatada: ${money(d.renda)} (${d.tipoRenda||"tipo a confirmar"})`,
   `10. Imóvel: ${d.cidade||"cidade não localizada"} — ${money(d.valorImovel)}`,
   `11. Entrada: ${money(d.entrada)}`,
   `12. FGTS: ${money(d.fgts)}`,
   `13. Prazo pretendido: ${d.prazo?d.prazo+" meses":"a confirmar"}`,
   `14. Banco pretendido: ${d.banco||"a definir"}`,
   "",
   p.length?`Pendências (${p.length}):`:"Pendências: nenhuma ✓"];
  p.forEach((x,i)=>lines.push(`${i+1}. ${x}`));
  return lines.join("\n");
}
export function whatsappMsg(d){
  const p=pendencias(d); const first=d.nome?", "+d.nome.split(" ")[0]:"";
  if(!p.length)
    return `Olá${first}! Recebi tudo o que faltava. ✅\nVou conferir e te retorno com o próximo passo.`;
  return [`Olá${first}! Para avançarmos com seu processo, ainda preciso de:`,"",
    ...p.map((x,i)=>`${i+1}. ${x}`),"",
    "Pode me enviar por aqui, por favor?"].join("\n");
}
export function summary(d, action){
  const p=pendencias(d);
  return [`Situação atual: ${d.nome||"cliente sem nome"} • ${progress(d)}% da triagem resolvida.`,
   "","O que já está ok:",
   ...[d.nome&&"Cliente: "+d.nome,d.origem&&"Origem: "+d.origem,d.valorImovel&&"Imóvel: "+money(d.valorImovel)+(d.cidade?" em "+d.cidade:""),
       d.renda&&"Renda relatada: "+money(d.renda),d.banco&&"Banco pretendido: "+d.banco].filter(Boolean).map(x=>"• "+x),
   "",`Pendências (${p.length}):`,...(p.length?p.map((x,i)=>(i+1)+". "+x):["Nenhuma ✓. Triagem completa para conferência."]),
   "","Próximo passo: "+(p.length?"cobrar/receber o que falta e conferir os documentos.":"conferir tudo, organizar PDF/pasta e preparar a parte do CB."),
   "","Ação executada: "+action].join("\n");
}

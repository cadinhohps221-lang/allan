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
   // Todas as ocorrências: em lote de PDFs, a 1ª menção pode ser título/
   // composição e o valor só aparece num documento seguinte.
   for(let from=0;;){
    const i=n.indexOf(label,from); if(i<0) break;
    from=i+label.length;
    const seg=text.slice(i+label.length,i+label.length+90);
    const m=seg.match(/r\$\s*([\d.]+(?:,\d{1,2})?)/i)||seg.match(/\b(\d{3,}(?:\.\d{3})*)\b/);
    if(m) return digits(m[1].split(",")[0]);
    const w=seg.match(/([a-záéíóúâêôãõç ]+?)(?:\s+reais|\s+mil\b|,|\.|$)/i);
    if(w){ const v=wordsToNumber(w[1].trim()+" "+( /mil\b/i.test(seg.slice(w.index||0,(w.index||0)+w[0].length+5))?"mil":"")); if(v) return String(v); }
    const words=norm(seg).match(/((?:[a-z]+ )*(?:mil|milhao|milhoes)(?: [a-z]+)*)/);
    if(words){ const v=wordsToNumber(words[1]); if(v) return String(v); }
   }
  }
  return "";
}
const MONTHS={janeiro:1,fevereiro:2,marco:3,abril:4,maio:5,junho:6,julho:7,agosto:8,setembro:9,outubro:10,novembro:11,dezembro:12};

// Data de nascimento falada/ditada: 28/11/1981, 28/11 de 1981, 28/11 de 81,
// 28-11-1981, 28.11.1981, 28 11 1981, 1981-11-28, 28 de novembro de 1981,
// vinte e oito de novembro de mil novecentos e oitenta e um.
export function parseBirthDate(textRaw){
  const text=String(textRaw||""); const n=norm(text);
  const valid=(y,m,d)=>{
    y=+y;m=+m;d=+d;
    if(y<100) y+= y<=26?2000:1900;
    if(y<1900||y>2026||m<1||m>12||d<1||d>31) return "";
    const iso=`${y}-${String(m).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
    const dt=new Date(iso+"T00:00:00Z");
    return !Number.isNaN(dt.getTime())&&dt.toISOString().slice(0,10)===iso?iso:"";
  };
  let m=n.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if(m) return valid(m[1],m[2],m[3]);
  m=n.match(/\b(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-]|\s+de\s+)(\d{4}|\d{2})\b/);
  if(m) return valid(m[3],m[2],m[1]);
  m=n.match(/\b(\d{1,2})\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+(\d{4}|\d{2})\b/);
  if(m) return valid(m[3],MONTHS[m[2]],m[1]);
  m=n.match(/\b(\d{1,2})\s+(\d{1,2})(?:\s+de)?\s+(\d{4}|\d{2})\b/);
  if(m) return valid(m[3],m[2],m[1]);
  // Por extenso (dia e/ou ano), com mês nomeado.
  m=n.match(/([a-z ]+?)\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+([a-z0-9 ]+?)(?:,|\.|$)/);
  if(m){
    const dayWords=m[1].trim().split(/\s+/);
    let day=null;
    for(let k=Math.min(4,dayWords.length);k>=1&&!day;k--){
      const cand=dayWords.slice(-k).join(" ");
      day=/^\d+$/.test(cand)?+cand:wordsToNumber(cand);
      if(day&&(day<1||day>31)) day=null;
    }
    let year=/^\d+$/.test(m[3].trim())?+m[3].trim():wordsToNumber(m[3]);
    if(!year){const yw=m[3].trim().split(/\s+/);for(let k=yw.length;k>=1&&!year;k--)year=wordsToNumber(yw.slice(0,k).join(" "));}
    if(day&&year) return valid(year,MONTHS[m[2]],day);
  }
  return "";
}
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
  for(const mm of text.matchAll(/(?:telefone|whatsapp|celular)[:\s]*(\(?\d{2}\)?\s*9?\d{4}[- ]?\d{4})/gi)){
    if(digits(mm[1]).length>=10){out.telefone=digits(mm[1]);break;}
  }
  m=out.telefone?null:text.match(/(?:telefone|whatsapp|celular)[:\s]*(\(?\d{2}\)?\s*9?\d{4}[- ]?\d{4})/i);
  if(!out.telefone) { m=n.match(/(?:telefone|whatsapp|celular)[:\s]+([a-z0-9 .\-]+?)(?:,|e-?mail|origem|$)/);
    if(m){ const d=spokenDigits(m[1]); if(d.length>=10&&d.length<=11) out.telefone=d; } }
  // nascimento (só com rótulo, para data solta não virar nascimento no intake)
  if(/nascimento/.test(n)){ const bd=parseBirthDate(text); if(bd) out.nascimento=bd; }
  // nome
  m=text.match(/(?:cliente|complemento do|complemento da|nome|primeiro proponente|proponente|comprador|compradora)[:\s]+([A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç]+(?:\s+(?:de|da|do|das|dos|[A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç]+)){1,5})/i);
  if(m) out.nome=m[1].split(/\n|\s+(?:CPF|Telefone|Nascimento|Endereco|Endereço|Estado civil|Renda|Saldo|Cidade|Origem|Corretor|Quinto Andar|Banco|Prazo)\b/i)[0].trim();
  if(/whatsapp/.test(n)&&/chegou|origem/.test(n)) out.origem="WhatsApp";
  if(/instagram/.test(n)) out.origem="Instagram";
  if(/indicacao de corretor|indicação de corretor/.test(n)) out.origem="Indicação de corretor";
  if(/nao e quinto andar|sem quinto andar|quinto andar\s*[:\-]?\s*nao\b|quinto andar\s*[:\-]?\s*não\b/.test(n)) out.quintoAndar="Não";
  else if(/quinto andar|5 andar/.test(n)) out.quintoAndar="Sim";
  if(/sem corretor|instagram direto|whatsapp direto/.test(n)) out.corretor="Sem corretor";
  else {
    m=text.match(/corretor:\s*([A-ZÁÉÍÓÚ][\wÁÉÍÓÚáéíóú]+(?:\s+[A-ZÁÉÍÓÚ][\wÁÉÍÓÚáéíóú]+){0,3})/);
    if(m&&!/^(sem|quinto andar)$/i.test(m[1].trim())) out.corretor=m[1].trim();
  }
  if(/\bsolteir[oa]\b/.test(n)){out.estadoCivil="Solteiro(a)";out.conjugeRenda="Não se aplica";}
  if(/\bcasad[oa]\b/.test(n)) out.estadoCivil="Casado(a)";
  if(/(?:so|somente|apenas)\s+(?:ele|ela|o primeiro|a primeira|[a-z]+)\s+compoe|so o 1|composicao de renda\s*:\s*(?:so|somente|apenas)\b/.test(n)) out.composicaoRenda="Só o 1º proponente";
  if(/composicao de renda\s*:\s*(?:conjuge|casal|os dois|ambos)/.test(n)) out.composicaoRenda="Casal/ambos";
  if(/conjuge nao compoe|marido nao compoe|esposa nao compoe/.test(n)) out.conjugeRenda="Não";
  if(/\bclt\b/.test(n)) out.tipoRenda="CLT";
  else if(/autonom|mei|empresari/.test(n)) out.tipoRenda="Autônomo/MEI";
  out.renda=moneyAfter(text,["renda mensal clt:","renda mensal:","renda clt de","renda de","renda:","renda"])||out.renda;
  out.valorImovel=moneyAfter(text,["valor do imovel","imovel de","imóvel de","imovel:","imóvel:"])||out.valorImovel;
  if(!out.valorImovel){ const mm=text.match(/im[óo]vel em[^.]*?de\s*r\$\s*([\d.]+)/i); if(mm) out.valorImovel=digits(mm[1]); }
  out.entrada=moneyAfter(text,["entrada de","entrada:","entrada"])||out.entrada;
  out.fgts=moneyAfter(text,["saldo de fgts","fgts de","fgts:","fgts"])||out.fgts;
  m=n.match(/prazo(?: pretendido)?\s*(?:de|:)?\s*(\d{2,3})\s*meses/);
  if(m) out.prazo=m[1];
  else { m=n.match(/prazo(?: pretendido)?\s*(?:de|:)?\s*([a-z ]+?)\s+meses/); if(m){const v=wordsToNumber(m[1]); if(v) out.prazo=String(v);} }
  m=text.match(/cidade(?: do im[óo]vel)?\s*:\s*([A-ZÁÉÍÓÚ][\wÁÉÍÓÚáéíóú ]+?)(?:\/[A-Z]{2}\b|,|\.|\n|$)/i);
  if(m) out.cidade=m[1].trim();
  else { m=text.match(/(?:imóvel|imovel) em\s+([A-ZÁÉÍÓÚ][\wÁÉÍÓÚáéíóú ]+?)(?:\/|\s+de\s+r\$|,|\.)/i);
    if(m) out.cidade=m[1].trim(); }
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
    // Cliente em branco/genérico ("Sem nome", "do cliente" etc.) nunca casa
    // por nome/texto/pergunta geral; só identificador forte acima vincula.
    if(isGenericClientName(d.nome)) return {client:c,score,why};
    const name=norm(fields.nome||""); const dn=norm(d.nome||"");
    if(name&&dn&&name===dn){score+=70;why.push("nome completo");}
    else if(name&&dn){ const a=name.split(" "),b=dn.split(" ");
      if(a[0]===b[0]&&a[a.length-1]===b[b.length-1]){score+=45;why.push("primeiro e último nome");} }
    if(!fields.nome&&dn&&norm(text).includes(dn)){score+=70;why.push("nome no texto");}
    // Só o primeiro nome ("como está a Juliana?"): vincula se for único na
    // lista; se houver duas Julianas, cai em dúvida e pede confirmação.
    else if(!fields.nome&&dn){
      const first=dn.split(" ")[0];
      if(first.length>=3&&new RegExp("\\b"+first+"\\b").test(norm(text))){
        const sameFirst=clients.filter(c=>norm(c.data.nome||"").split(" ")[0]===first).length;
        score+=sameFirst===1?50:40; why.push("primeiro nome");
      }
    }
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
    return [`Olá${first}! Recebi tudo o que faltava. ✅`,"",
      "1. Documentos e informações recebidos.",
      "2. Vou conferir tudo com calma.",
      "3. Te retorno por aqui com o próximo passo."].join("\n");
  return [`Olá${first}! Para avançarmos com seu processo, ainda preciso de:`,"",
    ...p.map((x,i)=>`${i+1}. ${x}`),"",
    "Pode me enviar por aqui, por favor?"].join("\n");
}
export const FIELD_LABELS={nome:"Nome",cpf:"CPF",nascimento:"Nascimento",telefone:"Telefone/WhatsApp",
 email:"E-mail",origem:"Origem",corretor:"Corretor/parceiro",quintoAndar:"Quinto Andar",
 estadoCivil:"Estado civil",composicaoRenda:"Composição de renda",conjugeRenda:"Cônjuge compõe renda",
 renda:"Renda relatada",tipoRenda:"Tipo de renda",cidade:"Cidade do imóvel",valorImovel:"Valor do imóvel",
 entrada:"Entrada",fgts:"FGTS",prazo:"Prazo pretendido",banco:"Banco pretendido"};
export function phaseOf(d){
  const p=pendencias(d);
  if(!p.length) return "Triagem completa — conferir e preparar a parte do CB";
  const docTitles=new Set((d.docs||[]).map(x=>x.title));
  if(p.every(x=>docTitles.has(x))) return "Documentos";
  return "Triagem";
}
// Distingue fato conferido em documento de dado apenas relatado no texto.
export function okItems(d){
  const items=[]; const docDone=id=>(d.docs||[]).some(x=>x.id===id&&x.done);
  if(d.nome) items.push(`Cliente (1º proponente): ${d.nome}`);
  if(d.cpf) items.push(`CPF ${docDone("identificacao")?"conferido em documento":"relatado, a conferir em documento"}: ${d.cpf}`);
  if(d.nascimento) items.push(`Nascimento ${docDone("identificacao")?"conferido":"relatado"}: ${d.nascimento}`);
  if(d.telefone) items.push(`Telefone/WhatsApp relatado: ${d.telefone}`);
  if(d.email) items.push(`E-mail relatado: ${d.email}`);
  if(d.origem) items.push(`Origem: ${d.origem}${d.quintoAndar?` | Quinto Andar: ${d.quintoAndar}`:" | Quinto Andar: a confirmar"}${d.corretor?` | Corretor: ${d.corretor}`:""}`);
  if(d.estadoCivil) items.push(`Estado civil ${docDone("estadoCivilDoc")?"conferido em certidão":"relatado"}: ${d.estadoCivil}`);
  if(d.composicaoRenda) items.push(`Composição de renda relatada: ${d.composicaoRenda}`);
  if(d.renda) items.push(`Renda relatada: ${money(d.renda)}${d.tipoRenda?` (${d.tipoRenda})`:""}${docDone("rendaDoc")?" — comprovantes recebidos":" — a conferir em documento"}`);
  if(d.cidade||d.valorImovel) items.push(`Imóvel pretendido: ${d.cidade||"cidade não localizada"} — ${money(d.valorImovel)}`);
  if(d.entrada) items.push(`Entrada relatada: ${money(d.entrada)}`);
  if(d.fgts) items.push(`Saldo de FGTS relatado: ${money(d.fgts)}${docDone("fgtsDoc")?" — CTPS/extrato recebidos":" — a conferir em extrato"}`);
  if(d.prazo) items.push(`Prazo pretendido: ${d.prazo} meses (pretensão do cliente, não prazo aprovado)`);
  if(d.banco) items.push(`Banco pretendido: ${d.banco} (a definir/confirmar na fonte vigente)`);
  const done=(d.docs||[]).filter(x=>x.done);
  if(done.length) items.push(`Documentos recebidos/conferidos (${done.length}/${(d.docs||[]).length}): ${done.map(x=>x.title).join("; ")}`);
  return items;
}
// Divergência entre o que já estava cadastrado e o que chegou agora.
// Documento prevalece sobre texto para dado objetivo; texto que corrige
// cadastro também é aplicado, mas a divergência fica apontada p/ conferência.
export function divergences(before, fields, source="texto"){
  const out=[];
  for(const [k,v] of Object.entries(fields||{})){
    if(!v||!before?.[k]) continue;
    const a=norm(before[k]), b=norm(v);
    if(a===b) continue;
    if(k==="nome"&&a.split(" ")[0]===b.split(" ")[0]) continue;
    out.push(`${FIELD_LABELS[k]||k}: estava “${before[k]}”, chegou “${v}” (${source}). `+
      (source==="documento"?"Documento prevalece; confira se é do mesmo cliente.":"Atualizei pelo texto; confirme se foi correção ou erro de digitação."));
  }
  return out;
}
// Uma única pergunta, a que mais destrava agora (não repetir o que já se sabe).
export function nextQuestion(d){
  if(!d.nome) return "Qual é o nome completo do 1º proponente?";
  if(!d.quintoAndar&&/corretor|indicacao|imobiliaria/.test(norm(d.origem+" "+d.corretor)))
    return "É cliente de indicação Quinto Andar?";
  if(!d.cpf||d.cpf.length!==11) return "Qual é o CPF do 1º proponente, confirmado em documento?";
  if(!d.telefone) return "Qual é o telefone/WhatsApp do cliente?";
  if(!d.origem) return "Por onde o cliente chegou: WhatsApp, Instagram ou indicação?";
  if(!d.quintoAndar) return "É indicação Quinto Andar ou não?";
  if(!d.composicaoRenda) return "Quem compõe a renda: só o 1º proponente ou também cônjuge/outra pessoa?";
  if(!d.renda) return "Qual é a renda relatada e o tipo (CLT, autônomo/MEI etc.)?";
  if(!d.cidade||!d.valorImovel) return "Qual é a cidade e o valor do imóvel pretendido?";
  if(!d.entrada) return "Quanto o cliente tem de entrada?";
  if(!d.banco) return "Já há banco pretendido ou ainda está a definir?";
  const doc=(d.docs||[]).find(x=>!x.done);
  if(doc) return `Consegue enviar: ${doc.title}?`;
  return "";
}
// Só o nome, sem nenhum outro dado: "Maria Silva", "cliente Maria Silva".
// Pergunta/status, comando ou nome acompanhado de dados não entra aqui.
// Michelangelo (assistente), Cadinho e Allan (operadores) nunca são nome
// de cliente: vocativo/saudação a eles não dispara a regra do só-nome.
export function isReservedPersonName(text){
  const n=norm(text).trim().replace(/[!?.,\s]+$/,"").trim();
  return ["michelangelo","cadinho","allan","ludo","operador","operadora"].includes(n);
}
export function parseOnlyName(textRaw){
  let text=String(textRaw||"").trim().replace(/[.!]+$/,"").trim();
  text=text.replace(/^(?:novo cliente|cliente novo|cliente|nome(?: do cliente)?)\s*[:\-]?\s+/i,"").trim();
  if(!text||/[0-9@,;:?/\\]/.test(text)) return "";
  if(isReservedPersonName(text)||isGreeting(text)) return "";
  const words=text.split(/\s+/);
  if(words.length<1||words.length>6) return "";
  // Vocativo ao assistente/operador no meio da frase ("tudo bem
  // michelangelo", transcrição de voz sem pontuação) não é nome de cliente.
  if(words.some(w=>["michelangelo","cadinho"].includes(norm(w)))) return "";
  const stop=new Set(["sim","nao","criar","crie","cria","confirmar","confirmo","cancelar","cancela",
    "whatsapp","instagram","corretor","banco","renda","imovel","entrada","fgts","prazo","telefone",
    "email","cpf","documento","documentos","pendencia","pendencias","status","resumo","ficha","mensagem",
    "como","qual","quais","quem","onde","quando","porque","obrigado","obrigada","bom","boa","dia","tarde","noite","ola","oi","opa","alo","tudo","bem","voce","vc","esta","ta"]);
  const particles=new Set(["de","da","do","das","dos","e"]);
  for(const w of words){
    if(!/^[A-Za-zÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç]+(?:[-'][A-Za-zÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç]+)?$/.test(w)) return "";
    if(stop.has(norm(w))) return "";
  }
  if(words.length===1&&words[0].length<3) return "";
  return words.map((w,i)=>particles.has(norm(w))&&i>0?norm(w)
    :w[0].toUpperCase()+w.slice(1).toLowerCase()).join(" ");
}
export function confirmationAnswer(textRaw){
  const n=norm(textRaw).trim().replace(/[.!]+$/,"").trim();
  if(/^(sim|confirmo|confirmar|confirmado|cria|criar|crie|pode criar|cria sim|sim cria|sim pode|pode|isso|correto|ok|quero|desejo|vai|manda ver)$/.test(n)) return "yes";
  if(/^(nao|negativo|cancela|cancelar|nao cria|nao criar|nao quero|deixa|agora nao|melhor nao)$/.test(n)) return "no";
  return "";
}

export function isGenericClientName(name){
  return ["","sem nome","cliente","do cliente","da cliente","novo cliente","cliente novo","sem cadastro"].includes(norm(name).trim());
}
export function isGreeting(text){
  let n=norm(text).trim().replace(/[!?.\s]+$/,"").trim();
  if(isReservedPersonName(n)) return true;
  // Vocativo ao assistente/operador no começo ou no fim não muda a
  // saudação: "tudo bem, michelangelo?", "michelangelo, tudo bem",
  // "oi cadinho", "bom dia allan" (voz pode vir sem pontuação).
  n=n.replace(/^(michelangelo|cadinho|allan|ludo)\b[,\s]*/,"").trim();
  n=n.replace(/[,\s]+\b(michelangelo|cadinho|allan|ludo)$/,"").trim();
  if(isReservedPersonName(n)) return true;
  return /^(ola|oi|opa|alo|bom dia|boa tarde|boa noite|e ai|tudo bem( com voce)?|como vai|como voce esta|como vc esta|como esta|obrigado|obrigada|valeu|perfeito|beleza|show|entendi)$/.test(n)
    || /^(ola|oi|opa|alo|bom dia|boa tarde|boa noite|e ai)[,\s]+(tudo bem( com voce)?|como vai|como voce esta)$/.test(n);
}
// Conversa do operador com a IA: saudação, funcionamento da ferramenta,
// organização do trabalho e ajuda genérica NÃO dependem da base de
// conhecimento. A base vazia só bloqueia regra dinâmica/factual sem fonte.
export function isConversationalGeneral(text){
  const n=norm(text).trim();
  if(!n) return false;
  if(isGreeting(text)) return true;
  if(/^(ola|oi|opa|alo|bom dia|boa tarde|boa noite|e ai)\b/.test(n)&&
     !/\b(cliente|cpf|telefone|documento anexo|segue documento)\b/.test(n)) return true;
  if(/\b(voce|vc) (esta|ta) funcionando\b|\besta funcionando\b|\bconsegue me ajudar\b|\bpode me ajudar\b|\bquem e voce\b|\bo que voce faz\b|\bpara que (serve|voce serve)\b/.test(n)) return true;
  if(/\bcomo (usar|uso|funciona|comeco|comecar)\b.*\b(ferramenta|sistema|analista|triagem|novo chat|assistente|chat geral)\b/.test(n)) return true;
  if(/\b(me ajuda|me ajude|ajuda a|ajude a|quero ajuda|preciso de ajuda)\b.*\b(organizar|montar|escrever|criar|preparar|revisar|resumir|priorizar)\b/.test(n)) return true;
  if(/\b(monta|monte|cria|crie|escreve|escreva|prepara|prepare|organiza|organize)\b.*\b(texto|mensagem generica|checklist generico|roteiro|lista de tarefas|plano de trabalho)\b/.test(n)) return true;
  if(/^(obrigado|obrigada|valeu|perfeito|entendi|beleza|show)\b/.test(n)) return true;
  // Nome, personalidade, memória e papo geral: conversa, nunca busca/cita base.
  if(/\b(seu nome|teu nome|nome agora|se chama|chamar voce|personalidade)\b/.test(n)) return true;
  // Chamar o Michelangelo pelo nome é falar COM o assistente, não citar
  // cliente — salvo comando/consulta de cliente ou regra dinâmica, que
  // seguem o fluxo próprio (pasta, pendência, taxa/FGTS...).
  if(/\bmichelangelo\b/.test(n)&&
     !/\b(cliente|pendencia|pendencias|documento|documentos|pasta|triagem|ficha|whatsapp|taxa|parcela|fgts|mcmv|banco|caixa|itau|inter|bradesco|santander|cpf|telefone|nascimento|atualiza|atualizar|abre|abrir|entra|entrar|cria|criar|cadastra|cadastrar)\b/.test(n))
    return true;
  if(/^(lembra|lembre|guarda|guarde|anota|anote|esquece|esqueca|apaga|apague|corrige|corrija)\b/.test(n)) return true;
  if(/\b(minha preferencia|eu prefiro|prefiro que|gosto que|nao gosto)\b/.test(n)) return true;
  return false;
}
// Base só entra quando a pergunta pede regra/procedimento/fonte de verdade.
// Papo, nome, memória, saudação e uso da ferramenta não buscam nem citam.
export function needsKnowledge(text){
  const n=norm(text).trim();
  if(parseClientFolderCommand(text)||parseClientFieldUpdate(text)) return false;
  if(isConversationalGeneral(text)) return false;
  if(isDynamicQuestion(text)) return true;
  return /\b(regra|procedimento|fonte|fontes|precedencia|hierarquia|normativo|help card|pasta|documento|documentos|pendencia|pendencias|checklist|triagem|matricula|certidao|ctps|comprovante|formulario|siopi|sicaq|sictd|quinto andar|isolve|cb negocial|crm|cartorio|despachante|contrato|registro|liberacao|assinatura|conformidade|vendedor|comprador|imovel|renda|estado civil|uniao estavel|cnh|irpf|extrato|banco|caixa|itau|bradesco|santander|inter|brb)\b/.test(n);
}
// Memória duradoura do operador/empresa: comando explícito de lembrar,
// corrigir ou esquecer. Não é fonte de regra bancária.
export function parseMemoryCommand(text){
  const raw=String(text||"").trim();
  const n=norm(raw);
  let m=raw.match(/seu nome (?:agora )?(?:é|eh|vai ser|será|sera)\s+([A-Za-zÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç]+)/i);
  if(m) return {action:"save",key:"nome_assistente",scope:"company",
    content:`O nome do assistente é ${m[1]}.`,name:m[1]};
  m=raw.match(/^(?:lembra|lembre|guarda|guarde|anota|anote)(?:\s+disso)?\s*[:,-]?\s*(?:que\s+)?(.{3,})$/i);
  if(m&&!/^(disso|isso)$/i.test(m[1].trim())){
    const content=m[1].trim().replace(/[.!]+$/,"");
    const slug=norm(content).replace(/[^a-z0-9]+/g,"_").slice(0,48);
    return {action:"save",key:"memoria_"+slug,scope:"operator",content};
  }
  m=raw.match(/^(?:esquece|esqueca|apaga|apague)(?:\s+disso)?\s*[:,-]?\s*(?:que\s+)?(.{3,})$/i);
  if(m) return {action:"forget",match:m[1].trim()};
  if(/^esquece|^esqueca/.test(n)) return {action:"forget",match:""};
  return null;
}
export function greetingReply(text,operatorName="",historyCount=0){
  const quem=operatorName?`, ${operatorName}`:"";
  const n=norm(text).trim();
  if(/^(obrigado|obrigada|valeu)\b/.test(n)) return operatorName?`Boa, ${operatorName}. Tamo junto.`:"Boa. Tamo junto.";
  if(/^(perfeito|entendi|beleza|show)\b/.test(n)) return `Beleza${quem}. Vamos nessa.`;
  if(/\b(esta|ta) funcionando\b/.test(n)) return `Tô funcionando sim${quem}. Pode mandar.`;
  if(/^tudo bem/.test(n)) return `Tudo bem${quem}. E contigo?`;
  if(/^bom dia/.test(n)) return `Bom dia${quem}. E aí, o que pegou?`;
  if(/^boa tarde/.test(n)) return `Boa tarde${quem}. Que que pegou?`;
  if(/^boa noite/.test(n)) return `Boa noite${quem}. E aí?`;
  const variants=[`E aí${quem}. Tudo bem?`,`Oi${quem}. Que que pegou?`,`Boa${quem}. E aí?`,`Opa${quem}. Pode mandar.`];
  const seed=[...String(text||"")].reduce((a,c)=>a+c.charCodeAt(0),0)+Number(historyCount||0);
  return variants[Math.abs(seed)%variants.length];
}
export function generalFallbackReply(text,operatorName="",historyCount=0){
  const n=norm(text).trim();
  if(isGreeting(text)||/\b(esta|ta) funcionando\b/.test(n)||/^(ola|oi|opa|alo|bom dia|boa tarde|boa noite|e ai|obrigado|obrigada|valeu|perfeito|entendi|beleza|show)\b/.test(n))
    return greetingReply(text,operatorName,historyCount);
  if(/\bcomo (usar|uso|funciona|comeco|comecar)\b|\bo que voce faz\b|\bpara que serve\b/.test(n)){
    return ["Funciona assim:",
      "1. Novo chat: jogue texto, informação ou documento; eu identifico se é cliente novo ou existente, sem duplicar.",
      "2. Conversa do cliente: acompanhe a conversa e abra a Triagem para ver pendências, documentos e próximo passo.",
      "3. Assistente geral: converse comigo sem misturar com cliente, organize tarefas e monte textos ou checklists genéricos.",
      "4. Regra de banco/FGTS/taxa/MCMV: eu só respondo com fonte vigente cadastrada e aprovada na base; sem fonte, fica a confirmar.",
      "Quer testar com um cliente ou prefere organizar outra coisa primeiro?"].join("\n");
  }
  if(/checklist/.test(n)){
    return ["Checklist genérico de triagem:",
      "1. Identificar cliente, origem e banco pretendido.",
      "2. Conferir dados pessoais e de contato.",
      "3. Conferir renda, composição de renda e estado civil.",
      "4. Conferir imóvel, valor, entrada e vendedor.",
      "5. Separar documentos recebidos dos que ainda faltam.",
      "6. Registrar pendências e definir o próximo passo.",
      "Exigência específica de banco ou produto continua a confirmar na fonte vigente. Quer que eu adapte esse checklist para algum caso?"].join("\n");
  }
  if(/\b(organizar|priorizar|plano de trabalho|lista de tarefas)\b/.test(n)){
    return ["Vamos organizar. Me jogue as tarefas ou casos em qualquer ordem que eu separo assim:",
      "1. Urgente: trava cliente ou prazo.",
      "2. Importante: destrava a próxima etapa.",
      "3. Pode esperar: não bloqueia ninguém agora.",
      "Depois eu devolvo a lista numerada com o próximo passo de cada item."].join("\n");
  }
  if(/\b(texto|mensagem|escrever|montar|preparar|revisar)\b/.test(n)){
    return "Consigo ajudar a montar ou revisar o texto. Me diga para quem é, o objetivo e os pontos que não podem faltar; eu devolvo uma versão pronta para você conferir, sem inventar dado de cliente nem regra de banco.";
  }
  return "Entendi. Vamos por partes: me conta o caso do seu jeito que eu organizo daqui.";
}
export function dynamicGuardReply({includeApply=true}={}){
  const lines=["Não localizado nas fontes atuais da base de conhecimento; a confirmar.",
    "Não vou inventar regra de banco, taxa, parcela, CET, FGTS, MCMV, prazo, elegibilidade ou aprovação sem fonte vigente.",
    "Para eu responder com segurança, cadastre e aprove na base uma fonte atual (Help Card atual, módulo vivo do banco, normativo vigente, tela/sistema ou retorno oficial), indicando banco, produto e a regra consultada.",
    "Se preferir, me diga o banco/produto e eu deixo a consulta organizada para conferir nessa fonte."];
  if(includeApply) lines.push("Quer que eu aplique isso a algum cliente quando a fonte estiver confirmada? Se sim, me diga o nome ou jogue a informação/documento dele.");
  return lines.join("\n");
}
export function validateGeneralAiText(txt, sourceText=""){
  let t=String(txt||"").replace(/\[object Object\]/g,"").trim().replace(/^#{1,6}\s*/gm,"");
  if(!t) return "";
  if(/aprov\w* garantid|garanto|prometo|com certeza (vai|sera) aprov|taxa garantida/.test(norm(t))) return "";
  if(/como posso (te |lhe )?ajuda|posso te ajudar hoje|primeira coisa que voce precisa (resolver|discutir)|prazer trabalhar com voce|estou aqui para (te |lhe )?ajudar|como posso ser util|em que posso (te |lhe )?ajudar/.test(norm(t))) return "";
  const source=norm(sourceText);
  if(/\b(sou o michelangelo|meu nome e michelangelo|aqui e o michelangelo)\b/.test(norm(t))&&
     !/quem e voce|seu nome|como voce se chama|qual.*nome/.test(source)) return "";
  for(const m of t.matchAll(/\d+[.,]\d+\s*%/g)) if(!source.includes(norm(m[0]))) return "";
  for(const m of t.matchAll(/r\$\s*[\d.]+/gi)) if(!source.includes(norm(m[0]))) return "";
  t=t.split("\n").map(x=>x.trim()).filter(Boolean).slice(0,14).join("\n");
  if(t.length>2200) t=t.slice(0,2200).trim()+"…";
  return t;
}
// Pergunta geral/de conhecimento no Novo chat NÃO é intake: não cria nem
// correlaciona cliente e não altera triagem. Só vira cliente com nome+dado,
// documento ou comando explícito de cadastrar/atualizar.
export function isGeneralKnowledgeQuestion(text, fields={}){
  const n=norm(text).trim();
  if(!n) return false;
  if(isGreeting(text)) return true;
  if(/\b(cadastra|cadastrar|crie|criar|atualiza|atualizar|adiciona|adicionar|registra|registrar|inclui|incluir|salva|salvar|corrige|corrigir)\b.*\b(cliente|triagem|cadastro|pendencia)\b/.test(n)) return false;
  if(/\b(cliente|complemento do|complemento da)\b/.test(n)&&fields.nome) return false;
  const strong=["cpf","email","telefone","nascimento","renda","valorImovel","entrada","fgts","prazo","cidade","corretor","composicaoRenda","conjugeRenda"];
  if(strong.some(k=>fields[k])) return false;
  if(fields.nome&&Object.keys(fields).some(k=>k!=="nome"&&k!=="banco")) return false;
  if(/ficha.*(crm|cb)|mensagem.*whatsapp|quais clientes|lista.*clientes|como esta|qual.*situacao|o que falta|quais.*pendencia/.test(n)) return false;
  if(isConversationalGeneral(text)) return true;
  const questionForm=/\?\s*$/.test(String(text||"").trim())||
    /^(como|qual|quais|quando|onde|quem|quanto|quantos|por ?que|pode|consigo|consegue|da pra|e possivel|precisa|tem como|me explica|explica|duvida|o que|em que|para que)\b/.test(n);
  if(!questionForm) return false;
  const topic=/fgts|banco|caixa|itau|inter|bradesco|santander|banco do brasil|\bbrb\b|taxa|parcela|cet\b|juros|financia|mcmv|minha casa|documento|documentacao|regra|aceita|aceitam|autonomo|mei|clt|renda|entrada|imovel|vendedor|matricula|prazo|idade|enquadramento|aprov|simula|quinto andar|corretor|certidao|ctps|comprovante|ferramenta|sistema|triagem|assistente|organizar|checklist|texto/.test(n);
  const interrogativeStart=/^(como|qual|quais|quando|onde|quem|quanto|quantos|por ?que|o que|em que|para que)\b/.test(n);
  return topic||interrogativeStart;
}

// Regra central de contexto do Allan: distinguir conversa SOBRE CLIENTE de
// IA FALANDO COM O OPERADOR. Em dúvida, NÃO salva em cliente: pergunta antes.
export function isClientNavigationCommand(text){
  const n=norm(text).trim();
  if(!n||/pendencia|documento|ficha|whatsapp|taxa|fgts/.test(n)) return false;
  return /\b(entra|entrar|abre|abrir|mostra|mostrar|vai|ir|leva|levar)\b[^.?!]{0,60}\b(cliente|conversa|parte|triagem)\b/.test(n)
    || /\b(entra|entrar|abre|abrir|mostra|mostrar)\b\s+(na|no|a|o|para|pra)?\s*(da|do|de)?\s*[a-z]{3,}/.test(n);
}
export function classifyContext({text="",fields={},hasFiles=false,currentClientName="",contextChoice=""}={}){
  const n=norm(text).trim();
  if(contextChoice==="general") return {context:"general",reason:"operador confirmou pergunta geral"};
  if(contextChoice==="client") return {context:"client",reason:"operador confirmou que é de cliente"};
  if(hasFiles) return {context:"client",reason:"documento/arquivo é intake de cliente"};
  if(parseClientFolderCommand(text)||parseClientFieldUpdate(text))
    return {context:"client",reason:"comando operacional de cliente (pasta/atualizar campo)"};
  if(isClientNavigationCommand(text)) return {context:"client",reason:"comando de entrar/abrir cliente existente"};
  // Histórico/transcrição longa de processo colada (mesmo no Assistente
  // geral) é cliente: nome/identificadores + banco/imóvel/matrícula/laudo/
  // conformidade. Nunca vira pergunta geral com citação de base.
  const processSignals=(n.match(/matricula|laudo|conformidade|siopi|sicaq|sictd|proposta|contrato|vendedor|imovel|caixa|banco|pendencia|exigencia|engenharia|avaliacao|despachante|cartorio|assinatura/g)||[]).length;
  if(String(text||"").length>500&&processSignals>=4&&
     (fields.nome||fields.cpf||fields.telefone||fields.email||/proposta\s*(n|numero|#)?\s*\d|matricula\s*(n|numero|#)?\s*\d/.test(n)))
    return {context:"client",reason:"histórico longo de processo/cliente colado"};
  if(currentClientName&&!isGenericClientName(currentClientName))
    return {context:"client",reason:"conversa aberta de cliente identificado"};
  const strongIdEarly=!!(fields.cpf||fields.email||fields.telefone);
  const clientDataEarly=Object.keys(fields).filter(k=>k!=="nome");
  if(fields.nome&&(strongIdEarly||clientDataEarly.length)) return {context:"client",reason:"nome acompanhado de dado de cliente"};
  if(strongIdEarly) return {context:"client",reason:"identificador de cliente"};
  if(isConversationalGeneral(text)) return {context:"general",reason:"conversa do operador com a IA"};
  if(isExplicitAllClientsQuestion(text))
    return {context:"general",reason:"consulta explícita de todos os clientes"};
  if(/como esta|qual.*situacao|resumo|status|o que falta|quais.*pendencia|proximo passo|ficha.*(crm|cb)|prepara.*ficha|monta.*ficha|(mensagem|texto).*(whatsapp|cliente)|cobra.*(documento|pendencia)/.test(n))
    return {context:"client",reason:"consulta/comando sobre cliente específico"};
  const strongId=!!(fields.cpf||fields.email||fields.telefone);
  const clientData=Object.keys(fields).filter(k=>k!=="nome");
  if(fields.nome&&(strongId||clientData.length)) return {context:"client",reason:"nome acompanhado de dado de cliente"};
  if(strongId) return {context:"client",reason:"identificador de cliente"};
  if(parseOnlyName(text)) return {context:"client",reason:"só nome, com confirmação antes de criar"};
  if(/\b(cadastra|cadastrar|crie|criar|atualiza|atualizar|adiciona|adicionar|registra|registrar|inclui|incluir)\b.*\b(cliente|triagem|cadastro)\b/.test(n))
    return {context:"client",reason:"comando explícito de cliente"};
  const ambiguousRef=/\b(ele|ela|dele|dela|nesse caso|neste caso|esse cliente|essa cliente|o cliente|a cliente|isso vale|e nesse|e neste)\b/.test(n);
  const questionForm=/\?\s*$/.test(String(text||"").trim())||/^(como|qual|quais|quando|onde|quem|quanto|por ?que|pode|consigo|consegue|da pra|precisa|e possivel)\b/.test(n);
  if(ambiguousRef&&(questionForm||clientData.length))
    return {context:"doubt",reason:"referência ambígua sem cliente identificado"};
  if(isGeneralKnowledgeQuestion(text,fields)) return {context:"general",reason:"pergunta geral/de conhecimento"};
  if(clientData.length)
    return {context:"doubt",reason:"dado solto sem nome/identificador de cliente"};
  if(n) return {context:"doubt",reason:"sem sinal seguro de cliente nem de pergunta geral"};
  return {context:"doubt",reason:"mensagem vazia"};
}
// Visão de todos só com pedido explícito de todos/clientes no plural.
// Dentro de um cliente, "quais são as pendências?" é daquele cliente.
export function isExplicitAllClientsQuestion(text){
  const n=norm(text);
  return /\b(todos|todas)\b.*\b(clientes|pendencias)\b|\bpendencias\b.*\b(todos|todas)\b|\bquais clientes\b|\bquem\b.*\b(clientes|pendencias)\b|\b(lista|resumo|visao geral)\b.*\b(clientes|pendencias)\b/.test(n);
}
export function detectIntent(text, hasFiles=false, currentClientName=""){
  const n=norm(text);
  if(isDynamicQuestion(text)) return "dynamic";
  if(/ficha.*(crm|cb)|prepara.*ficha|monta.*ficha/.test(n)) return "ficha";
  if(/(mensagem|texto).*(whatsapp|cliente)|cobra.*(documento|pendencia)/.test(n)) return "whatsapp";
  if(isExplicitAllClientsQuestion(text)) return "list";
  if(/como esta|qual.*situacao|resumo|status|o que falta|quais.*(pendencias|documentos)|documentos? (faltam|faltando|pendentes)|proximo passo/.test(n)) return "status";
  if(!currentClientName&&/(quais|lista).*(clientes|pendencia)/.test(n)) return "list";
  if(!hasFiles&&/\?\s*$/.test(String(text||"").trim())) return "question";
  return "info";
}
// Regra dinâmica (taxa, parcela, FGTS, MCMV, aprovação...) nunca sai da
// memória da IA: sem fonte vigente acessível nesta aplicação, é a confirmar.
export function isDynamicQuestion(text){
  const n=norm(text).trim();
  const questionForm=/\?\s*$/.test(String(text||"").trim())||
    /^(como|qual|quais|quando|onde|quem|quanto|quantos|por ?que|pode|consigo|consegue|da pra|e possivel|precisa|tem como|me explica|explica|o que)\b/.test(n);
  if(!questionForm) return false;
  return /taxa|parcela|cet\b|juros|aprov|enquadramento|elegib|mcmv|minha casa|fgts|financia|percentual|prazo|idade|subsidio|entrada minima|valor (maximo|minimo)|limite.*(financia|renda|idade|valor)|banco.*(aceita|aceitam|exige|pede)|qual banco|documento.*(precisa|necessario|exigido)|regra|peculiaridade/.test(n);
}

// Pesquisa estruturada da base: banco + produto + campo. A fonte é usada
// internamente; a resposta sintetiza o valor, sem colar trecho nem exibir fonte.
const KB_BANKS=[["Caixa",/\bcaixa\b/],["Itaú",/\bitau\b/],["Inter",/\binter\b/],
 ["Bradesco",/\bbradesco\b/],["Santander",/\bsantander\b/],["BRB",/\bbrb\b/],
 ["Banco do Brasil",/\b(banco do brasil|b\. ?brasil|\bbb\b)/]];
export function parseKnowledgeQuery(text,history=[]){
 const n=norm(text).trim();
 const bank=(KB_BANKS.find(([,re])=>re.test(n))||[])[0]||null;
 let field=null;
 if(/\btaxa|juros\b/.test(n)) field="taxa";
 else if(/\bprazo\b/.test(n)) field="prazo";
 else if(/\bltv|percentual financiad/.test(n)) field="ltv";
 else if(/\btarifa\b/.test(n)) field="tarifa";
 else if(/\bvalor minimo\b/.test(n)) field="valorMinimo";
 else if(/\bfgts\b/.test(n)) field="fgts";
 let product="aquisicao-residencial";
 if(/portabilidade/.test(n)) product="portabilidade";
 else if(/comercial/.test(n)) product="comercial";
 else if(/terreno|lote/.test(n)&&!/constru/.test(n)) product="terreno";
 else if(/constru/.test(n)) product="construcao";
 else if(/garantia de imovel|home equity|real facil|credito com garantia/.test(n)) product="garantia";
 else if(/pro ?cotista/.test(n)) product="pro-cotista";
 else if(/mcmv|minha casa/.test(n)) product="mcmv";
 else if(/leilao|adjudicad/.test(n)) product="leilao";
 const asksSource=/qual (e )?a fonte|de onde (voce )?tirou|mostra a fonte|cita a fonte/.test(n);
 const shortContinuation=n.length<=45&&/^(e|e no|e na|no|na|agora|e o|e a)\b/.test(n);
 if(shortContinuation||asksSource||(!field&&bank)||(field&&!bank)){
   const prev=[...history].reverse().find(m=>m.role==="user"&&norm(m.text)!==n&&
     /taxa|prazo|fgts|ltv|tarifa/.test(norm(m.text)));
   if(prev){ const p=parseKnowledgeQuery(prev.text,[]);
     return {bank:bank||p.bank,field:field||p.field,
       product:/aquisicao|residencial|comercial|terreno|constru|portabilidade|garantia|cotista|mcmv|leilao/.test(n)?product:p.product,
       asksSource,continuation:true}; }
 }
 return {bank,field,product,asksSource,continuation:false};
}
export function knowledgeProductMatches(entry,product){
 const p=norm(`${entry?.product||""} ${entry?.subject||""}`);
 if(!entry?.product) return false;
 if(product==="aquisicao-residencial")
   return /aquisicao residencial/.test(p)&&!/comercial|terreno|constru|portabilidade|garantia|cotista|mcmv|pmcmv|leilao|adjudicad|pessoa juridica|\bpj\b/.test(p)&&!(/\bsfi\b/.test(p)&&!/sfh/.test(p));
 if(product==="comercial") return /comercial/.test(p)&&!/pessoa juridica|\bpj\b/.test(p);
 if(product==="terreno") return /terreno|lote/.test(p)&&!/constru|pessoa juridica|\bpj\b/.test(p);
 if(product==="construcao") return /constru/.test(p);
 if(product==="portabilidade") return /portabilidade/.test(p);
 if(product==="garantia") return /garantia/.test(p);
 if(product==="pro-cotista") return /pro ?cotista/.test(p);
 if(product==="mcmv") return /mcmv|pmcmv/.test(p);
 if(product==="leilao") return /leilao|adjudicad/.test(p);
 return true;
}
const KB_LABELS=["taxa","prazo","ltv","amortizacao","despesas acessorias","valor minimo",
 "valores min/max","tarifa","inclusao das despesas","requisitos","produtos disponiveis"];
export function extractKnowledgeField(entry,field){
 const lines=String(entry?.content||"").split("\n").map(x=>x.trim()).filter(Boolean);
 const label={taxa:/^taxa(\s*\(\d+\))?\s*:/,prazo:/^prazo(\s*max\.?)?(\s*\(\d+\))?\s*:/,
  ltv:/^ltv(\s*\(\d+\))?\s*:/,tarifa:/^tarifa(\s*\(\d+\))?\s*:/,
  valorMinimo:/^valor minimo\s*:/}[field];
 if(!label) return "";
 const start=lines.findIndex(l=>label.test(norm(l)));
 if(start<0) return "";
 const out=[];
 for(let i=start;i<lines.length&&out.length<18;i++){
   const l=lines[i],nl=norm(l);
   if(i>start&&KB_LABELS.some(k=>nl.startsWith(k+":")||nl.startsWith(k+" ("))) break;
   if(i>start&&/^(obs\.|observacoes|propostas anteriores|minhas vantagens|preservacao da taxa|esta linha e|importante!|reciprocidade)/.test(nl)) break;
   out.push(l);
 }
 let text=out.join("\n").replace(/^[^:]+:\s*/,"").trim();
 if(field==="taxa"){
   const kept=text.split("\n").filter(l=>/%|^(sbpe|pre-fixada|poupanca|cdi|sac|mix|juros poupanca|nova taxa|vigencia|comunicado)/i.test(norm(l))&&
     !/equivalentes nominais|preservacao/.test(norm(l)));
   text=kept.slice(0,14).join("\n").replace(/\s*\(anterior:[^)]*\)/gi,'');
   if(!/%/.test(text)) return "";
 }
 if(field==="prazo"){
   const m=text.match(/(\d+)\s*a\s*(\d+)\s*x?/i)||text.match(/ate\s*(\d+)\s*(meses|x)?/i);
   if(!m) return "";
   return m[2]&&m[1].length<4?`${m[1]} a ${m[2]} meses`:`até ${m[1]} meses`;
 }
 return text.slice(0,900);
}
export function structuredKnowledgeReply(entries,q){
 if(!q?.field) return null;
 if(q.field==="fgts"){
   const bySubject=s=>entries.find(e=>norm(e.subject).includes(s));
   const mod=bySubject("modalidades"),req=bySubject("requisitos do trabalhador"),
     imovel=bySubject("requisitos do imovel"),valor=bySubject("valor");
   if(!mod){ const e=entries[0]; if(!e) return null;
     return {reply:String(e.content||"").replace(/\s+/g," ").trim().slice(0,700),used:[e]}; }
   const clean=e=>String(e?.content||"").split("\n").map(x=>x.trim())
     .filter(x=>x&&!/^(manual:|acesse o manual|versao \d)/i.test(norm(x)))
     .join(" ").replace(/\s+/g," ").slice(0,520);
   const lines=["Dá pra usar o FGTS assim:",clean(mod)];
   if(req) lines.push("Do trabalhador: "+clean(req));
   if(imovel) lines.push("Do imóvel: "+clean(imovel));
   if(valor) lines.push(clean(valor));
   return {reply:lines.filter(Boolean).join("\n"),used:[mod,req,imovel,valor].filter(Boolean)};
 }
 if(!q.bank) return null;
 const candidates=entries.filter(e=>norm(e.bank)===norm(q.bank)&&
   knowledgeProductMatches(e,q.product)&&extractKnowledgeField(e,q.field))
   .sort((a,b)=>(a.source_precedence??99)-(b.source_precedence??99)||(/sfh|sbpe/.test(norm(b.product))?1:0)-(/sfh|sbpe/.test(norm(a.product))?1:0));
 const e=candidates[0]; if(!e) return null;
 const value=extractKnowledgeField(e,q.field);
 const productLabel={ "aquisicao-residencial":"aquisição residencial","comercial":"aquisição comercial",
  "terreno":"terreno","construcao":"construção","portabilidade":"portabilidade",
  "garantia":"crédito com garantia de imóvel","pro-cotista":"Pró-Cotista","mcmv":"MCMV","leilao":"leilão"}[q.product];
 const fieldLabel={taxa:"taxa",prazo:"prazo",ltv:"LTV",tarifa:"tarifa",valorMinimo:"valor mínimo"}[q.field];
 const reply=q.field==="prazo"
   ? `No ${q.bank}, ${productLabel}, o prazo é de ${value}.`
   : `No ${q.bank}, ${productLabel}, a ${fieldLabel} é:\n${value}`;
 return {reply,used:[e]};
}
export function dynamicAnswer(d){
  const banco=d?.banco?` para ${d.banco}`:"";
  return ["Sobre taxa/parcela/FGTS/MCMV/aprovação: não localizado nas fontes atuais desta aplicação; a confirmar na fonte vigente.",
   "1. Fonte a consultar, nesta ordem: Help Card atual, módulo vivo do banco, pasta/normativos vigentes, tela/sistema, documento ou retorno oficial do processo.",
   `2. Sem essa consulta${banco}, não vou inventar taxa, parcela, percentual, enquadramento nem prometer aprovação ou prazo.`,
   "3. Simulação não é aprovação; pré-aprovação não é contratação.",
   "Próximo passo: consultar a fonte vigente e só então responder com o parâmetro confirmado."].join("\n");
}
export function analystReply({data:d, action="", fileNotes=[], divs=[]}={}){
  const p=pendencias(d); const ok=okItems(d); const q=nextQuestion(d);
  const lines=[
   `Situação atual: ${d.nome||"cliente sem nome"} • fase: ${phaseOf(d)} • ${progress(d)}% da triagem resolvida`+
     `${d.origem?` • origem: ${d.origem}`:""}${d.banco?` • banco pretendido: ${d.banco}`:" • banco a definir"}.`,
   "","O que já está ok:",
   ...(ok.length?ok.map((x,i)=>`${i+1}. ${x}`):["1. Nada confirmado ainda."]),
   "",`Pendências (${p.length}):`,
   ...(p.length?p.map((x,i)=>`${i+1}. ${x}`):["Nenhuma ✓. Triagem completa para conferência."]),
   "","Próximo passo: "+(p.length
     ?"receber/conferir o que falta na ordem acima, sem pedir de novo o que já está ok."
     :"conferir tudo, organizar PDF/pasta do cliente e preparar a parte do CB (sem lançar sem autorização).")];
  if(q&&p.length) lines.push("",`Pergunta para destravar: ${q}`);
  if(divs.length) lines.push("","Divergências para conferir:",...divs.map((x,i)=>`${i+1}. ${x}`));
  if(action||fileNotes.length){
    lines.push("","Ação executada: "+(action||"informação registrada."));
    fileNotes.forEach((x,i)=>lines.push(`${i+1}. ${x}`));
  }
  return lines.join("\n");
}
export function clientsOverview(clients){
  const list=[...(clients||[])].sort((a,b)=>(b.pendencias??pendencias(b.data).length)-(a.pendencias??pendencias(a.data).length));
  if(!list.length) return "Situação atual: nenhum cliente cadastrado ainda.\n\nPróximo passo: jogue texto ou documento no Novo chat que eu identifico e crio/correlaciono.";
  const lines=["Situação atual dos clientes:"];
  list.forEach((c,i)=>{
    const pend=c.pendencias??pendencias(c.data).length;
    lines.push(`${i+1}. ${c.data.nome||"Sem nome"} — ${c.progress??progress(c.data)}% • ${pend?pend+" pendência(s)":"sem pendências ✓"} • fase: ${phaseOf(c.data)}${c.data.banco?` • banco pretendido: ${c.data.banco}`:""}`);
  });
  const worst=list.find(c=>(c.pendencias??pendencias(c.data).length)>0);
  lines.push("","Próximo passo: "+(worst?`começar por ${worst.data.nome||"cliente sem nome"}, que tem mais pendências; abra a conversa ou jogue a informação no Novo chat que eu correlaciono sem duplicar.`:"todos completos para conferência; preparar a parte do CB de cada um."));
  return lines.join("\n");
}
// Valida a saída da IA antes de mostrar: a extração determinística é a fonte
// de verdade. IA que promete, inventa taxa/valor ou se alonga é descartada.
export function validateAiText(txt, data){
  let t=String(txt||"").replace(/\[object Object\]/g,"").trim().replace(/^#{1,6}\s*/gm,"");
  if(!t) return "";
  if(/aprov\w* garantid|garanto|prometo|com certeza (vai|sera) aprov|taxa garantida/.test(norm(t))) return "";
  if(/como posso (te |lhe )?ajuda|posso te ajudar hoje|primeira coisa que voce precisa (resolver|discutir)|prazer trabalhar com voce|estou aqui para (te |lhe )?ajudar|como posso ser util|em que posso (te |lhe )?ajudar/.test(norm(t))) return "";
  if(/\b(sou o michelangelo|meu nome e michelangelo|aqui e o michelangelo)\b/.test(norm(t))&&
     !/quem e voce|seu nome|como voce se chama|qual.*nome/.test(source)) return "";
  if(/\d+[.,]\d+\s*%/.test(t)) return ""; // taxa percentual nunca vem da IA sem fonte
  const allowed=new Set([data?.renda,data?.valorImovel,data?.entrada,data?.fgts].filter(Boolean).map(v=>String(Number(v))));
  for(const m of t.matchAll(/r\$\s*([\d.]+)/gi)){
    if(!allowed.has(String(Number(m[1].replace(/\./g,""))))) return "";
  }
  t=t.split("\n").map(x=>x.trim()).filter(Boolean).slice(0,5).join("\n");
  if(t.length>700) t=t.slice(0,700).trim()+"…";
  return t;
}
export function summary(d, action){ return analystReply({data:d, action}); }


// --- Comandos operacionais de cliente (pasta / abrir / atualizar campo) ---
// Não são pergunta de regra: não buscam base, não citam fonte e não listam
// todas as pendências. Nome falado/transcrito pode vir curto ou distorcido:
// correlaciona sem truncar e, em dúvida, pede confirmação com candidatos.
const NAME_STOP=/\s+(?:e\s+)?(?:atualiza|atualizar|corrige|corrigir|muda|mudar|altera|alterar|coloca|registra|para\s+atualizar|pra\s+atualizar)\b.*$/i;
function cleanSpokenName(raw){
  let name=String(raw||"").replace(NAME_STOP,"").replace(/[.!?,;:]+$/,"").trim();
  name=name.replace(/^(?:o|a|do|da|de|cliente|conversa|pasta|triagem|parte)\s+/i,"").trim();
  if(!name||isGenericClientName(name)) return "";
  if(/^(como|qual|quais|onde|quando|quem)\b/i.test(norm(name))) return "";
  const words=name.split(/\s+/);
  if(words.length>7||words.some(w=>!/^[A-Za-zÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç'-]+$/.test(w))) return "";
  const particles=new Set(["de","da","do","das","dos","e"]);
  return words.map((w,i)=>particles.has(norm(w))&&i>0?norm(w)
    :w[0].toUpperCase()+w.slice(1).toLowerCase()).join(" ");
}
export function parseClientFolderCommand(text){
  const raw=String(text||"").trim(); const n=norm(raw);
  if(/^(como|qual|quais|onde|quando|por ?que)\b/.test(n)) return null; // procedimento genérico
  const m=raw.match(/\b(abre|abrir|cria|criar|monta|montar|organiza|organizar|prepara|preparar)\b[^.?!]{0,30}?\bpasta\b\s*(?:do|da|de|para|pra)?\s*(?:cliente\s+)?(.+)$/i);
  if(!m) return null;
  const name=cleanSpokenName(m[2]);
  if(!name) return null;
  return {action:/^(cria|criar|monta|montar)$/i.test(m[1])?"create":"open",name};
}
export function parseClientTargetName(text){
  const raw=String(text||"").trim();
  const folder=parseClientFolderCommand(raw);
  if(folder) return folder.name;
  let m=raw.match(/\b(?:conversa|parte|triagem|pasta)\s+(?:do|da|de)\s+(?:cliente\s+)?([A-Za-zÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç' -]+)$/i)
    ||raw.match(/\b(?:conversa|parte|triagem|pasta)\s+(?:do|da|de)\s+(?:cliente\s+)?([A-Za-zÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç' -]+?)(?:\s+e\s+(?:atualiza|corrige|muda|altera)|\s*,|\s+para\s+atualizar)/i)
    ||raw.match(/\b(?:entra|entrar|abre|abrir|mostra|mostrar|vai|ir)\b[^.?!]{0,40}?\bcliente\s+([A-Za-zÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç' -]+)$/i);
  if(m) return cleanSpokenName(m[1]);
  m=raw.match(/\b(?:nascimento|telefone|whatsapp|celular|e-?mail|cpf|renda|banco|cidade|origem|corretor)\s+(?:do|da|de)\s+([A-Za-zÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç' -]+)$/i);
  if(m&&!/^(janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/i.test(m[1].trim()))
    return cleanSpokenName(m[1]);
  return "";
}
const UPDATE_FIELDS=[
  ["nascimento",/data de nascimento|nascimento/,"data de nascimento"],
  ["telefone",/telefone|whatsapp|celular/,"telefone/WhatsApp"],
  ["email",/e-?mail/,"e-mail"],
  ["cpf",/\bcpf\b/,"CPF"],
  ["banco",/\bbanco\b/,"banco pretendido"],
  ["cidade",/\bcidade\b/,"cidade do imóvel"],
  ["valorImovel",/valor do imovel/,"valor do imóvel"],
  ["entrada",/\bentrada\b/,"entrada"],
  ["fgts",/\bfgts\b/,"saldo de FGTS"],
  ["prazo",/\bprazo\b/,"prazo pretendido"],
  ["renda",/\brenda\b/,"renda relatada"],
  ["estadoCivil",/estado civil/,"estado civil"],
  ["origem",/\borigem\b/,"origem"],
  ["corretor",/\bcorretor\b/,"corretor/parceiro"],
];
export function parseClientFieldUpdate(text){
  const raw=String(text||"").trim(); const n=norm(raw);
  if(!/\b(atualiza|atualizar|corrige|corrigir|muda|mudar|altera|alterar|coloca|colocar|registra|registrar|bota|botar|informa|informar|anota|anotar|salva|salvar|grava|gravar)\b/.test(n)) return null;
  const verbAt=n.search(/\b(atualiza|atualizar|corrige|corrigir|muda|mudar|altera|alterar|coloca|colocar|registra|registrar|bota|botar|informa|informar|anota|anotar|salva|salvar|grava|gravar)\b/);
  const found=UPDATE_FIELDS.find(([,re])=>{const i=n.search(re);return i>=0&&Math.abs(i-verbAt)<=60;});
  if(!found) return null;
  const [field,,label]=found;
  const fields=extract(raw);
  let value=field==="nascimento"?parseBirthDate(raw):(fields[field]||"");
  if(!value){
    const after=raw.split(/\b(?:para|pra|como|:|=)\b/i).join(" ").replace(/[.!?]+$/,"").trim();
    if(after&&after.length<=80&&!/^(atualiza|corrige|muda|altera)\b/i.test(after)) value=after;
  }
  if(field==="nascimento"&&value){
    const d=new Date(value+"T00:00:00Z");
    if(Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==value) value="";
  }
  return {field,label,value,missingValue:!value};
}
function editDistance(a,b){
  const dp=Array.from({length:a.length+1},(_,i)=>[i,...Array(b.length).fill(0)]);
  for(let j=0;j<=b.length;j++) dp[0][j]=j;
  for(let i=1;i<=a.length;i++) for(let j=1;j<=b.length;j++)
    dp[i][j]=Math.min(dp[i-1][j]+1,dp[i][j-1]+1,dp[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
  return dp[a.length][b.length];
}
const nameTokens=name=>norm(name).split(/\s+/).filter(w=>w&&!["de","da","do","das","dos","e"].includes(w));
export function matchClientByName(clients,rawName){
  const wanted=nameTokens(rawName);
  if(!wanted.length) return {status:"none",candidates:[]};
  const scored=(clients||[]).filter(c=>c.data?.nome&&!isGenericClientName(c.data.nome)).map(c=>{
    const tokens=nameTokens(c.data.nome); let score=0,exact=0,fuzzy=0;
    for(const w of wanted){
      if(tokens.includes(w)){score+=30;exact++;}
      else if(tokens.some(t=>t.length>=4&&w.length>=4&&editDistance(w,t)<=1)){score+=16;fuzzy++;}
      else if(tokens.some(t=>t.startsWith(w)||w.startsWith(t))){score+=10;fuzzy++;}
    }
    const full=wanted.join(" ")===tokens.join(" ");
    const subset=wanted.every(w=>tokens.includes(w));
    const firstLast=wanted.length>=2&&wanted[0]===tokens[0]&&wanted[wanted.length-1]===tokens[tokens.length-1];
    if(full) score+=60; else if(subset&&firstLast) score+=45; else if(subset) score+=25;
    const firstMatch=tokens[0]===wanted[0]||(tokens[0].length>=4&&wanted[0].length>=4&&editDistance(wanted[0],tokens[0])<=1);
    return {client:c,score,exact,fuzzy,firstMatch,strong:full||(subset&&firstLast)||(wanted.length===1&&exact===1)};
  }).filter(x=>x.score>=30&&x.firstMatch&&(wanted.length===1||x.exact+x.fuzzy>=2)).sort((a,b)=>b.score-a.score);
  if(!scored.length) return {status:"none",candidates:[]};
  const top=scored[0], second=scored[1];
  // Nome distorcido (fuzzy) ou empate: confirma antes, nunca cria/abre no chute.
  if(top.strong&&(!second||top.score-second.score>=20))
    return {status:"linked",client:top.client,candidates:scored.slice(0,3)};
  return {status:"doubt",candidates:scored.slice(0,3)};
}
// Texto falado ≠ texto exibido: na ligação, confirmação curta/resumo de uma
// frase. Pendências ficam escritas na tela/Triagem; lista só se pedirem
// explicitamente para ler.
export function shortSpokenReply(reply,requestText=""){
  const raw=String(reply||"").trim();
  const wantsRead=/\b(le|ler|leia|fala|fale|diz|diga)\b[^.?!]{0,30}\bpendencias\b/.test(norm(requestText));
  if(wantsRead){
    const m=raw.match(/Pendências \(\d+\):\n([\s\S]*?)(?:\n\nPróximo passo:|\n\nPergunta|$)/);
    const list=m?m[1].replace(/^\d+[.)]\s*/gm,"").split("\n").filter(Boolean).join("; "):"";
    return list?`Pendências: ${list}.`:"Sem pendências.";
  }
  let text=raw.split(/\n\s*\n/)[0]
    .split(/\n(?:O que já está ok|Pendências|Próximo passo|Pergunta para destravar|Fontes da base|Leitura do analista|Ação executada)/)[0]
    .replace(/^\s*\d+[.)]\s*/gm,"").replace(/[#*_`>]/g,"").replace(/\s+/g," ").trim();
  const pend=raw.match(/Pendências \((\d+)\)/);
  if(pend&&Number(pend[1])>0&&!/pendência/i.test(text))
    text+=` São ${pend[1]} pendências, deixei a lista escrita na tela.`;
  const sentences=text.match(/[^.!?…]+[.!?…]+|[^.!?…]+$/g)||[text];
  text=sentences.slice(0,2).map(x=>x.trim()).join(" ").trim();
  if(text.length>260) text=text.slice(0,257).trim()+"…";
  return text;
}

// Simulação fictícia da rotina autônoma de atualização de taxas/normativos.
// Fonte, banco e valores são inventados e marcados TESTE/FICTÍCIO. Nada aqui
// lê e-mail real, altera Help Card ou grava na base real de conhecimento:
// a "base de teste" é um objeto separado, descartável e reversível.
export const FICTIONAL_RATE_NOTICE = [
  "TESTE/FICTÍCIO — Comunicado bancário simulado (não é e-mail real).",
  "Banco Exemplo Fictício informa: aquisição residencial, taxa pré-fixada",
  "passa de 10,00% a.a. para 9,75% a.a. a partir da vigência fictícia.",
].join(" ");
export function parseFictionalRateNotice(notice=FICTIONAL_RATE_NOTICE){
  const m=String(notice).match(/de\s+([\d.,]+)%\s*a\.a\.\s+para\s+([\d.,]+)%\s*a\.a\./i);
  if(!m) return null;
  const num=s=>Number(s.replace(/\./g,"").replace(",","."));
  return {bank:"Banco Exemplo Fictício",product:"Aquisição residencial",
    field:"Taxa pré-fixada",before:num(m[1]),after:num(m[2]),unit:"% a.a."};
}
export function simulateAutonomousRateUpdate(){
  const change=parseFictionalRateNotice();
  const testBase={area:"base-de-teste-ficticia",realKnowledgeChanged:false,
    helpCardChanged:false,entries:[{...change,rate:change.after,
      source:"TESTE/FICTÍCIO — comunicado bancário simulado",status:"teste"}]};
  const fmt=v=>v.toFixed(2).replace(".",",")+"% a.a.";
  const reply=[
    "⚠️ TESTE/FICTÍCIO — simulação da atualização autônoma (nenhum e-mail real foi lido).",
    `1. Comunicado fictício recebido: ${change.bank}, ${change.product.toLowerCase()}.`,
    `2. Mudança detectada: ${change.field.toLowerCase()} de ${fmt(change.before)} para ${fmt(change.after)}.`,
    "3. Atualizei só a base de teste fictícia, separada da base real.",
    "4. Help Card e regras reais: sem nenhuma alteração.",
    "Para limpar, diga: limpar simulação fictícia.",
  ].join("\n");
  return {fictional:true,notice:FICTIONAL_RATE_NOTICE,change,testBase,reply,
    spokenReply:`Simulação fictícia feita: taxa de ${fmt(change.before)} para ${fmt(change.after)}, só na base de teste. Nada real foi alterado.`};
}
export function isFictionalSimulationCommand(text){
  const t=norm(text);
  if(/(limpar|apagar|desfazer|resetar).*(simulacao|teste).*(fictici|taxa|atualizacao)|limpar simulacao/.test(t)) return "reset";
  if(/(simul|test).*(atualizacao|taxa|normativo).*(fictici|autonom)|atualizacao (autonoma )?ficticia/.test(t)) return "run";
  return "";
}
export function fictionalSimulationResetReply(){
  return "TESTE/FICTÍCIO limpo: a base de teste fictícia foi descartada. Help Card e regras reais continuam sem alteração.";
}

import test from "node:test";
import assert from "node:assert/strict";
import { extract, classifyDoc, correlate, emptyClient, pendencias } from "../src/logic.js";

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

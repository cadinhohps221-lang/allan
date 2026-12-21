# Simulador Agilizar — resumo de estado
Fonte: CONTEXTO_PROJETO_SIMULADOR_AGILIZAR.txt recebido em 2026-12-20 (307.027 bytes, 1.784 linhas, SHA-256 2fc216963e141572cefc50184e42c415097b8f9222af4fad2de84b13252aaf8a). O topo do arquivo traz as atualizações mais recentes (20/12/2026); o restante é histórico desde 09/2026. Consultar o arquivo integral antes de qualquer ação técnica.

## Objetivo
Simulador habitacional multibanco da Agilizar: motor único independente do canal, Help Card como fonte de parâmetros, BotConversa/WhatsApp como canal atual, PDF por banco + comparativo, regras fail-closed sem evidência suficiente. Meta: clientes e corretores simulando 24h no WhatsApp; não direcionar tráfego pago antes de testar a entrega. Preservar contrato Motor/Endpoint independente do BotConversa para troca de fornecedor. Simulação não é aprovação.

## Estado em 20/12/2026 (topo do contexto)
- Fluxo original BotConversa 7502573, bloco API/Webhook, aponta para implantação histórica Google Apps Script Versão 100 (descrição V0130 não é a versão publicada; V100 de 26/09/2026). Não é a cópia isolada ServHost/V101.
- 18/12: dois lotes inesperados no WhatsApp de teste (10h01 e 10h03 Recife), cada um com 4 PDFs (comparativo, Bradesco, Itaú, Santander), sem pedido novo visível desde 05/12. Chamada doPost 09h56:47, fila v20ProcessPdfQueue_ 09h58:20, envios HTTP 200 10h01:26-38 e 10h03:06-17, timeout da fila 10h04:21. PDFs na pasta regular 06 - SIMULACOES GERADAS / 01 - TEMPORARIAS, gerados em duas sequências distintas; prazo Itaú/Bradesco mudou 420 -> 288 meses entre lotes.
- Confirmado o componente que enviou e o caminho atual; NÃO identificado quem/o que enfileirou os pedidos. Causa em aberto. Não contar como validação da V101 nem como teste isolado aprovado. Não atribuir timeout à origem.
- Próximo passo registrado: cruzar, só em leitura, o evento que enfileirou os pedidos (Execuções Apps Script 18/12 09h55-10h07 Recife x criação dos lotes no Drive x recebimentos WhatsApp; registro BotConversa correspondente). Sem novo envio, execução, publicação ou alteração em produção.

## Travas permanentes registradas
- Não disparar novo teste/envio, não executar/publicar/alterar produção, bot de clientes ou V100 sem autorização específica e caminho permitido.
- HTTP 200 / "Em resposta com sucesso" do BotConversa não comprova entrega; aceite só com PDF novo correspondente, um único anexo que abre no WhatsApp de teste autorizado, vinculado à solicitação/revisão correta, com recibo/registro.
- Resultado ambíguo/incerto não gera reenvio; idempotência e revisão confirmada são obrigatórias; resposta de revisão antiga é descartada.
- Não reaproveitar fluxo de clientes para homologação, não contornar bloqueio de acionamento, não usar URL pública para PDF privado, não divulgar V101 de teste, não usar PDF fictício com cliente.
- Credenciais nunca copiadas em documento; recriar no destino. Rotação de segredos HML é pendência separada.
- Taxas/regras dinâmicas vêm do Help Card vigente e fontes bancárias; V100 calculava com regras estáticas sem Help Card atual, serve como referência de contrato, não para reaproveitar taxas antigas.
- Bancos sem homologação/evidência ficam fail-closed; não promover regra de um banco/faixa para universal.

## V101 candidata isolada
- Motor/PDF testados localmente e em Apps Script isolado (03/12: Motor -> PDF real isolado PASS, 285 parcelas Santander/Zürich, sem deploy/WhatsApp). Portabilidade Node validada, PDFs fictícios gerados, fila/idempotência testadas offline.
- Coleta BotConversa isolada fluxo 9436935 aprovada em 04/12 com correção de entrada e nova confirmação; anexo manual de teste enviado uma vez ao contato pessoal autorizado, sem provar automação. Amostra automática de 05/12 07h01 chegou uma vez; rota temporária encerrada, não repetir.
- Falta fechar: entrega automática ponta a ponta autorizada (confirmação/revisão -> geração -> um único anexo no WhatsApp de teste) e limpeza da homologação; validação Help Card -> Motor com mudança controlada; transporte autenticado privado com recibo real; calibração financeira por banco.
- Calibração Caixa aberta (04/12): MCMV Classe Média SAC/TR 360 meses, juros/amortização/DFI/tarifa conferiram, MIP divergiu em 359 linhas (1ª oficial R$ 61,32 x V101 R$ 27,14), CET oficial 11,65% ausente no PDF V101. Não publicar com esse caso aberto; calibrar MIP com fontes/outros perfis e validar CET.
- Contingência operacional: envio manual pelo Bate-papo ao Vivo só com PDF já conferido da operação, na conversa certa, para urgência; não é entrega automática.

## Estrutura canônica registrada
- Fonte canônica: agilizarfinanciamentos@gmail.com. Backup independente: allan.agilizar@gmail.com.
- SISTEMA - SIMULADOR AGILIZAR (Drive) com 01 PRODUCAO, 02 HOMOLOGACAO, 03 TESTES TEMPORARIOS, 04 EVIDENCIAS E BENCHMARKS, 05 BACKUPS, 06 SIMULACOES GERADAS, 99 REVISAR E EXCLUIR. IDs completos no arquivo integral.
- Motor, Endpoint de homologação, Base Técnica, LOGS, README e pasta de PDFs temporários com IDs no arquivo integral. Antes de publicar em produção, auditar código Apps Script ativo contra IDs canônicos (havia IDs antigos hard-coded).
- Homologações históricas: Itaú V0126 e Santander V0127 concluídas/congeladas, Caixa V0128 concluída com produção bloqueada, BB V0129 concluída documentalmente sem publicação. Não reexecutar essas versões.
- Backup: ZIPs de teste V101 no Drive/Kit de Instalação e backups históricos de setembro conferidos por SHA-256 são parciais; restauração integral fora da hospedagem e cópia integral na nuvem ainda não comprovadas. Antes de cancelar serviço: exportar motor/PDF, parâmetros sem segredos, mapa de endereços/contas, instalação/teste/rollback, validar restauração separada e um PDF fictício no WhatsApp autorizado.

# Analista de Processos — ferramenta da equipe Agilizar, desenho aprovado em conversa
Data: 2026-12-21. Versão de teste, sem envio real e sem lançamento em CRM real.

## Forma
- Tela tipo chat, no padrão de uso do ChatGPT, sem copiar marca/logo.
- Cada cliente é uma conversa própria. Lista de conversas à esquerda, busca e novo cliente.
- Alerta vermelho com número de pendências ao lado do nome do cliente na lista.
- Ao clicar no cliente, abrem só duas abas: Conversa e Triagem.
- Operador genérico selecionável no canto inferior esquerdo, sem login nesta fase de teste. Registrar quem operou cada ação.
- Não exibir na tela a frase “cada cliente é uma conversa” nem o quadro de WhatsApp/Instagram/e-mail aguardando conexão.

- O botão se chama Novo chat, não Novo cliente. Ele abre um chat novo, vazio, sem exigir nome nem criar entrada na lateral esquerda antes da primeira informação; é só um novo chat. A conversa entra na lista quando a primeira informação identifica o cliente. Se o documento/informação colocado no chat em branco for de cliente que já existe na lista, a tela deve reconhecer, buscar e abrir/vincular à conversa existente, sem criar cliente duplicado; em caso de dúvida de correspondência, confirmar antes de vincular. Tudo que for jogado no chat é correlacionado com os clientes existentes; se resolver uma pendência de cliente já existente, a pendência é baixada e o contador/alerta vermelho atualiza, após conferência do documento/informação. Se não corresponder a nenhum cliente existente, cria um cliente novo e a conversa dele entra na lista.

## Conversa
- O Analista de Processos é uma IA conversacional dentro do chat: entende pergunta livre, texto colado/ditado e documentos, correlaciona sem duplicar, atualiza a triagem e pergunta só o necessário para destravar.
- Caixa grande embaixo para colar texto do jeito que chegou, digitar/ditar informação solta e anexar vários documentos/fotos/PDFs de uma vez; Enter envia, Shift+Enter quebra linha, mensagem aparece imediatamente e a digitação não trava durante o processamento.
- Histórico salvo por cliente, sem misturar clientes.
- Resposta organizada no padrão Agilizar: situação atual, o que já está ok, pendências, próximo passo, ação executada/a executar.
- Não inventar dado, taxa, parcela, enquadramento ou regra de banco. Campo não confirmado fica como não localizado/a confirmar e entra como pendência quando essencial.

## Triagem
- Visão aprovada: cliente no topo, origem, etapa (Triagem, Documentos, Simulação, Banco, Contrato), valores em destaque, operação, pendências marcáveis com progresso e próximo passo.
- Tudo que falta com alerta vermelho. Ao marcar recebido/conferido, sai do alerta e atualiza contador da lista e da aba.
- Botões dentro da triagem: copiar ficha CRM CB e copiar mensagem de WhatsApp pedindo só o que falta.
- Dados editáveis: nome do primeiro proponente, CPF, telefone, e-mail, origem, corretor/parceiro, cidade/valor do imóvel, entrada, FGTS, renda/tipo, composição, estado civil, prazo, banco/produto, observações.
- Checklist documental por cliente, editável.

## Exemplo de teste
- Marina Exemplo da Silva, fictícia e claramente marcada: WhatsApp, indicação de corretor, imóvel R$ 500.000 em Recife/PE, entrada R$ 150.000 + FGTS, renda R$ 11.000 CLT, casada, prazo pretendido 360 meses, CPF não localizado.
- Não tratar Marina como cliente real.
- Nos testes, entregar a Cadinho o texto de exemplo e um PDF fictício separado para cada documento faltante, para ele mesmo colar/anexar na ferramenta. Juliana Teste Pereira também é cliente fictícia de teste.

## Fora desta fase
- Login individual, envio de mensagem, lançamento em CRM CB real, simulação bancária oficial.
- Monitoramento exigido: verificar clientes que chegam por WhatsApp, Instagram e e-mail, correlacionar com clientes existentes, baixar pendência quando a informação resolver e criar cliente novo quando não existir. Depende de conectar/autorizar cada canal; não presumir acesso. Depois que cada pendência for resolvida, mandar novamente para o WhatsApp da empresa; Cadinho ainda não sabe como esse envio vai funcionar, então o mecanismo fica em aberto no desenho e nada deve ser enviado sem definição/autorização. Quando estiver tudo 100% ok, organizar o PDF e colocar a pasta do cliente num banco de dados com todas as informações e preparar também a parte do CB. Letras menores, no layout da referência enviada por Cadinho.

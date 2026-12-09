# Edição de motion por camadas no MCP

Base v0.22.0. Novos motions usam a timeline canônica. A montagem rápida continua disponível para projetos antigos e para quem a escolher na criação. O agente dirige e seleciona as versões.

## Estado e execução

1. O MCP lê timeline, fichas e materiais ligados ao projeto. Substituição, ajuste por item, restauração e aplicação de alternativa usam a revisão esperada e uma chave de idempotência.
2. A fila guarda a revisão canônica e a proposta de prévia, sem alterar o corte. O worker aplica a proposta àquele snapshot e renderiza só a janela solicitada. O resultado de prévia é distinto da entrega final. A escolha de uma prévia bem-sucedida gera uma revisão normal.
3. O worker programático usa janela local e quadro absoluto. O manifesto liga fonte, materiais, versão do runtime e janela. A mesma composição pode atravessar dois pedidos mantendo seu relógio.
4. A ficha liga roteiro, itens, evidência e som. O som segue um marcador do item ou a âncora de origem existente. A Clicko registra o plano, os eventos resolvidos, a revisão e as faixas. O agente decide onde a fala, a música e os efeitos entram.
5. O relatório por projeto separa dados de fila e revisão, escuta técnica e avaliação editorial. Usar Startup como base do ensaio MCP, Hotspot como referência interna de direção e as decisões da Sol para julgar virada e prova.

## Validação

Testar conflitos, repetição segura, comparação sem salvar, promoção, restauração, material fora do projeto, cancelamento, relógio programático e âncora removida. Inspecionar planos FFmpeg, validar contratos e usar respostas simuladas na fila. A entrega de software não encomenda mídias nem chama fornecedores pagos. A medição em reprodução e a avaliação cega de um filme inédito ficam para produção separada.

## Protocolo da próxima produção

1. Abra um projeto de motion e identifique a tese e uma janela de virada de até dez segundos. Selecione uma emenda comparável do Hotspot para entender a função visual e uma do lote de Startup para recuperar o problema. Use a Sol para conferir se a prova muda a interpretação da abertura.
2. Compare duas alternativas no mesmo intervalo. Registre versão, tempos do relatório, número de janelas processadas, fontes mantidas, quadro previsto e quadro observado para a imagem, o texto e o efeito. Use até um quadro como tolerância de sincronização.
3. Revise voz e mix no celular em volume semelhante. Registre a palavra que recebeu destaque, a clareza na pausa, a influência da trilha e dos efeitos e eventual ruído de fundo.
4. Exiba o trecho sem anunciar o assunto. Registre o tema percebido, o que mudou e qual cena deu a prova. Use quatro de cinco respostas corretas como meta inicial, com o tamanho e os limites da amostra registrados.

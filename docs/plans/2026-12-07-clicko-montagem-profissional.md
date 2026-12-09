# Montagem profissional na Clicko

Evoluir a edição da Clicko para motion e filmes cinematográficos guiados pela história. O agente dirige pelo MCP. O editor precisa deixar o diretor experimentar o tempo de uma ação, de uma reação e do som, conferindo o resultado antes de escolher um corte.

## Escopo

- Montagem por emenda, incluindo recortes que preservam relações entre planos, eventos e faixas.

- Revisão audiovisual pelo MCP e no Estúdio, com comparação e recuperação de versões.

- Seleção de tomadas, sequências editáveis e som ligado à mesma montagem.

- Intercâmbio para acabamento com materiais, cortes, marcadores e faixas religáveis.

- Validação com software e materiais existentes. Uma produção nova fica para autorização separada.

## Ponto de partida

A timeline atual ajusta itens e oferece A/B por janela. No ensaio da auditoria, encurtar o primeiro plano de 60 para 56 quadros deixou o seguinte no 60. Uma faixa de 33 planos consecutivos já alcançou o limite de itens. O pacote OTIO/XML hoje parte da montagem rápida. Os cortes anteriores são referência para avaliar ritmo, prova visual e som.

## Primeira entrega

A primeira entrega será liberada pelo ciclo de montagem e revisão dentro da Clicko. O agente edita pelo MCP. O intercâmbio para acabamento externo entra depois.

Usar uma sequência existente para antecipar a reação quatro quadros, mover o efeito ligado ao gesto e preservar a posição independente da fala. Comparar duas alternativas com o som de cada uma, aplicar uma e restaurar a revisão anterior.

A timeline e a fila que já existem podem atender esse recorte. A revisão precisa resolver a prévia no tempo da montagem. A ficha de som atual opera a 30 fps. A proposta é manter esse padrão na primeira entrega e tratar outras cadências de sequência na evolução do som.

A comparação A/B estará disponível no MCP e no player do Estúdio já na primeira entrega. O agente cria e escolhe as alternativas pelo MCP. O player permite alternar no mesmo quadro de referência, percorrer ou repetir o trecho e rever imagem e som. A revisão humana fica disponível quando desejada.

## Etapas propostas

1. Montagem por emenda com proteção de materiais, vínculos e revisões.

2. Prévia A/B, som de cada alternativa e revisão no Estúdio. As duas primeiras etapas formam o primeiro marco.

3. Seleção de tomadas, sequências editáveis e capacidade por trecho ativo.

4. Edição de diálogo, som direto e mixagem de sequência em cadências de cinema.

5. Exportação editável e homologação do intercâmbio para acabamento.

## Implementação e critérios de aceite

### Etapa 1 · Emendas profissionais na timeline

**Objetivo.** Permitir ao diretor ajustar uma emenda inteira com um comando e conferir suas consequências. Reutilizar a timeline, as revisões e o inventário já existentes. Ter uma única regra para calcular o resultado da simulação, da prévia e da gravação.

- Entregar dividir, inserir, remover com ou sem fechamento da lacuna, substituir tomada, ripple, roll e slip. O ripple desloca os itens das faixas selecionadas após o ponto de edição. O roll move a fronteira entre dois planos contíguos e mantém a duração total. O slip troca o intervalo na fonte e mantém a duração e a posição do plano. Permitir mover um plano entre vizinhos com slide depois de verificar o comportamento de roll e slip.

- Cada pedido usa a revisão de base, as faixas e itens afetados e os vínculos que acompanham a edição. As faixas independentes mantêm suas posições. Valide margem de origem, trilhas travadas, colisões e limites antes de enfileirar. Preserve sobreposições intencionais. Em divisão e recorte, religue um marcador ao fragmento certo pelo instante de origem ou sinalize que perdeu seu gesto.

- Devolver ao MCP uma lista de alterações com posições antigas e novas, duração, alertas e itens afetados. Ler, simular, comparar, aplicar e restaurar usam o mesmo contrato. Uma alternativa pode aplicar um conjunto de operações de forma atômica. O salvamento é idempotente. Uma revisão desatualizada volta com conflito e instrução para reler a timeline.

**Aceite.** Num caso controlado com uma fronteira em 60 quadros, um ripple de −4 traz o segundo plano ao quadro 56 e o gesto de 65 para 61, com fala independente intacta. Um roll de −4 revela quatro quadros anteriores do segundo plano e conserva o instante do gesto quando a fonte disponível permite. Testar corte reversível, segunda execução com a mesma chave, duas edições concorrentes, fonte sem margem, trilha travada, colisão, evento removido e cancelamento.

### Etapa 2 · Prévia A/B audiovisual no MCP e no Estúdio

**Objetivo.** Completar a primeira entrega. O diretor pode ouvir a emenda que realmente testou e julgar em qual quadro a reação chega. Aproveitar a fila da timeline, o mixer e o visualizador de sequência do Estúdio.

- Cada opção tem um snapshot imutável da mesma revisão, intervalo, taxa e proporção. Resolva a ficha de som contra cada snapshot antes de renderizar. Um efeito ligado ao gesto segue sua nova posição. Voz e música independentes conservam seus tempos. Som direto separado deixa muda a pista embutida correspondente. O trabalho registra estado, procedência, checksums, mapa de eventos e caminhos para inspeção.

- Expor no MCP os trabalhos, estados de execução, alterações e alertas. No Estúdio, abrir a comparação autorizada pelo projeto e pelo job. Usar um cursor compartilhado no tempo da montagem, traduzido para o tempo local de cada arquivo. Permitir alternar A/B, repetir a emenda em loop, andar quadro a quadro, ver a forma de onda e alternar mix completa e diálogo isolado quando disponível. Comentários são opcionais e ligados ao lado, à revisão e ao intervalo.

- Aplicar a alternativa escolhida somente se a revisão base continua válida. Conferir integridade e avisos antes de aplicar. Uma falha em uma alternativa ou cancelamento conserva a outra e o corte ativo. Adaptar os caches para considerar a janela, as fontes e o runtime de imagem e som.

**Aceite que libera a primeira entrega.** Usar trechos e faixas do Hotspot e de Startup disponíveis no acervo. Num projeto isolado, renderizar duas prévias de 6 a 10 segundos pelo MCP, com as mesmas tomadas e sem pedir ao modelo novos materiais. Um caso testa o efeito preso ao gesto. O outro testa a voz atravessando a mudança de imagem. Reproduzir no Estúdio, alternar no mesmo ponto, conferir escuta, aplicar e restaurar. Exigir erro de até um quadro nos eventos marcados, nenhuma lacuna involuntária, áudio original sem duplicação e fontes originais preservadas.

### Etapa 3 · Tomadas, sequências e capacidade de montagem

**Objetivo.** Montar um filme com várias cenas sem achatar a prova, o gesto ou a fonte original. Separar o teto de itens no documento do custo real de camadas simultâneas.

- Aproveitar análise de material, acervo e ficha de cena para selecionar intervalos por função. Registrar tomada, entrada e saída na fonte, alternativa e motivo de escolha. Conservar transcrição, áudio de origem, origem do arquivo e vínculo à prova de cena durante trocas.

- Introduzir sequências editáveis dentro do projeto, com IDs e revisões fixadas pela montagem principal. Uma cena pode mover-se inteira e continuar reabrível no seu próprio tempo. Preservar camadas, fontes e parâmetros de motion. Permitir uma camada de sequências aninhadas na primeira implementação e detectar ciclos antes de salvar.

- Planejar admissão por número total de itens e complexidade ativa no intervalo. Compilar apenas janelas afetadas e os contextos temporais necessários. Usar a imagem preparada ou mídia intermediária só onde o compositor precisar, mantendo o arquivo-mestre da cena e a origem editável.

**Aceite.** Montar com arquivos do acervo uma timeline de verificação de 90 segundos, com ao menos 60 planos em série, até oito camadas simultâneas e três sequências reabríveis. Alterar um detalhe de uma sequência, mover outra, trocar uma tomada e demonstrar que as sequências fora da mudança podem reaproveitar a prévia. Os limites são metas iniciais do ensaio.

### Etapa 4 · Som de sequência, diálogo e emoção

**Objetivo.** Dirigir áudio pelo que a cena quer fazer sentir. Tratar diálogo, som direto, ambiência, música e efeitos como faixas independentes que cruzam planos.

- Ampliar o mixer de cena para a sequência. Preservar cortes J e L, fades, ganhos, pausas, efeitos relativos ao gesto e decisões de silêncio. Manter vozes e leitos musicais independentes quando dirigidos assim. Permitir escuta por faixa e exportação de stems. Registrar intenção por frase e comparação de tomadas em volume semelhante.

- Após a primeira entrega a 30 fps, separar taxa da fonte, taxa racional da sequência e relógio de áudio. Derivar amostras a 48 kHz de fronteiras absolutas. Validar a leitura de fontes com cadência variável pelo tempo de origem. Homologar sequências em 24, 25, 30, 24000/1001 e 30000/1001 antes de anunciar suporte.

**Aceite.** Conferir ataque da voz e efeito no início, meio e fim de cada sequência de teste, com erro de até um quadro e nenhum acúmulo de deriva. Comparar fala seca, mix e stems. Na avaliação humana, registrar onde a pessoa percebeu a mudança, que palavra ganhou ênfase e que som ajudou ou competiu com o diálogo.

### Etapa 5 · Entrega editável para acabamento

**Objetivo.** Permitir que o trabalho de direção feito na Clicko siga para acabamento e possa ser reaberto. Generalizar o adaptador da montagem atual para a timeline canônica, com compatibilidade para os projetos antigos.

- Gerar pacote com OTIO, mídia original autorizada, intervalos, marcadores, legendas, áudio separado, stems e um manifesto de checksums e versões. Preservar efeitos que o formato destinatário representar. Nos demais, embalar o trecho renderizado com margens de corte, a fonte editável e uma indicação do tratamento usado. Manter o XML atual para o subconjunto compatível.

- Usar DaVinci Resolve como primeiro destino de homologação. Reabrir o pacote em uma instalação limpa do editor, religar os materiais e conferir a fronteira dos cortes, posições de áudio e marcadores. Registrar o que voltou editável e o que entrou como mídia renderizada. O pacote mantém linhagem para retomar o projeto na Clicko.

**Aceite.** Um conjunto com planos simples, sequência de motion e diálogo reabre com todos os meios localizáveis e cortes a até um quadro do original. Conferir a mix de referência com os stems e testar arquivo ausente, licença inválida e exportação repetida da mesma revisão.

## Medição e liberação

| Indicador | Procedimento e critério |
|---|---|
| Sincronismo | Comparar quadro previsto e observado em vídeo, texto e ataque de áudio. Tolerância de um quadro nos eventos do ensaio. |
| Velocidade de revisão | Medir planejamento, fila, render, primeiro quadro no player e troca A/B. Medir p50 e p95 com 20 amostras por condição fria ou em cache no mesmo ambiente. Para janela de 6 s em resolução de prévia, propor p95 até 20 s fria e até 3 s em cache. Registrar a máquina e as fontes. |
| Retrabalho | Operação de emenda única para os casos de aceite. Informe o número de itens movidos, a causa de cada aviso e as janelas recompiladas. |
| Robustez | Reenvio, edição concorrente, perda de material, cancelamento e restauração. Conferir que os originais e a revisão ativa preservam sua identidade antes da escolha. |
| Julgamento editorial | Registrar primeiro o que a pessoa esperava, o que a surpreendeu e qual imagem ou som deu a prova. Medir isso na próxima produção autorizada. Usar Sol para virada e Hotspot para integração de movimento e som. |

Implementar em entregas separadas sobre a timeline nova, validando a base local que antecede este plano. Manter os modos antigos acessíveis e usar projeto isolado para homologação. Documentar o contrato técnico, a verificação e o fluxo de direção no devlog e nos dois cofres. Levar o resultado de cada etapa ao CI. Nenhum filme novo nem API paga são necessários para a homologação técnica.

## Decisões de homologação

- Homologar com prévias técnicas temporárias feitas apenas com o acervo, em projeto de teste isolado.

- O primeiro marco exige a comparação no MCP e no player do Estúdio. As metas de duração, escala e latência acima são parâmetros iniciais de homologação e devem ser registradas com o ambiente de teste.

# Auditoria de emendas na Clicko

> O dissolve, a passagem pelo preto e a revelação por borda estão descritos em [[Estúdio de Vídeo#Transições entre clipes]]. O levantamento abaixo registra a condição observada antes da implementação.

## Evidência preparatória posterior

Em **Hotspot · prova editorial do contorno e do som**, no cofre audiovisual, o recorte por borda foi ensaiado fora do motor com os mesmos 14 quadros e o mesmo áudio da referência. A mão está presente no quadro 69 e sai no 70, enquanto a transição começa no 71. O cartão oferece quatro bordas observáveis. O protótipo deixa a marca e o título entrarem juntos e reserva o botão para depois. Há três versões de som sobre a mesma imagem para avaliar separadamente a cauda do papel e a antecipação do portal. O ensaio prepara a decisão editorial antes de qualquer desenho de implementação.


08/12/2026. Investigação técnica do projeto **Hotspot Meu ISP · A pergunta que muda de endereço**. A análise editorial está no cofre audiovisual em **Hotspot · investigação estética e transições**. Ações realizadas em perfil local isolado usando MCP. A timeline ficou na revisão 44 e o corte entregue continua sendo a exportação da revisão 43.

## Caminhos disponíveis

| Caminho | O que o editor já consegue | Limite que afeta uma emenda |
|---|---|---|
| Montagem de clipes | Dissolve e passagem pelo preto tipados no clipe de entrada | A sobreposição encurta a montagem pelo contrato. O relógio difere do desejado para adicionar uma passagem sobre cortes e batidas já assentados. |
| Timeline de motion | Cortes, roll, ripple, slip, slide, divisão de áudio, posição, escala, rotação, opacidade, recorte, máscara associada à pista por mídia e A/B | A emenda é implícita entre itens. Presets em effects são rejeitados. As camadas e os clipes podem simular procedimentos, com ajuste manual de janela, âncora e fonte. |
| Composição ou programa de cena | Revisão independente e render de janelas. A composição simples trabalha com imagem e formas. Um programa pode entregar o visual avançado como mídia. | A composição tem relógio próprio. A importação de um plano renderizado não traz tipografia, contorno e oclusão internos para edição entre clipes na timeline. |
| Exportação editável de motion | Trilhas, cortes e referência com acabamento composto quando necessário | O caminho de motion não emite um objeto de transição nativa. Sobreposições e máscaras podem exigir a faixa de referência composta. |

As duas alternativas existentes têm o mesmo áudio decodificado e a mesma duração. O operador comparou a passagem trocando a fonte do plano, não alterando o desenho da passagem. Uma simulação de split no quadro 451 teve sucesso. A troca de fonte também simulou com sucesso, preservou 1.254 quadros e marcou as âncoras da emenda e do portal como fonte alterada. Os dois rolls de quatro quadros falharam de forma rastreável por consumir mídia depois do fim ou antes do início. Isso aponta a necessidade de preparar folgas reais nos materiais selecionados. A operação exploratória apply_transition retornou 422 por não fazer parte da união de operações. Nenhuma simulação alterou a revisão.

## Ordem proposta

1. **Representar a emenda.** Criar um vínculo entre dois itens contíguos, com quadro de referência e extensão independente para cada lado. A duração global e as marcas intactas ficam fixas por padrão. Calcular folgas reais a partir dos recortes, velocidade e duração de origem. Na ausência de folga, retornar os quadros disponíveis nos dois lados e deixar explícitas as saídas editoriais possíveis, como encurtar a passagem, usar corte ou solicitar outra fonte.
2. **Simular, comparar e desfazer.** Reaproveitar o ciclo de revisão do MCP e o player A/B. Fazer a simulação dizer que intervalo e quais itens, eventos e canais mudariam. Permitir ajuste, remoção e aplicação por revisão. Se a origem de um evento semântico muda, a reancoragem pede evidência e uma decisão do diretor. Prévia e exportação usam o mesmo plano de render e os intervalos de cache registram a dependência das fontes vizinhas.
3. **Começar por três famílias.** Corte preciso por gesto ou forma, dissolve e passagem pelo preto com curva explícita, e revelação por máscara local à emenda. Para esta última, receber alvo de atenção em cada plano e permitir posição normalizada, direção, máscara, curva, borda e sustentação do destino. O rastreio automático, se chegar depois, oferece candidatos com revisão humana. J/L e caudas de ambiente usam o relógio do corte, com posição do áudio independente da posição de imagem.
4. **Preservar intercâmbio.** Exportar a parte representável como transição OTIO e incluir uma janela composta com origem e intervalo para as passagens específicas da Clicko. Abrir o pacote de volta e verificar se o corte, o áudio, a duração e a transição representável coincidem. [Estrutura de transições em OpenTimelineIO](https://opentimelineio.readthedocs.io/en/v0.17.0/tutorials/otio-timeline-structure.html)

## Aceite proposto

- Na janela do papel para o portal, conservar 252 quadros de saída em cada alternativa e o áudio decodificado idêntico no teste de imagem. Na rodada de som, manter a imagem equivalente e mudar apenas a cauda ou a entrada escolhida.
- Em imagem, conferir a ausência de quadro escuro involuntário ou congelamento introduzido para tapar a falta de fonte. A janela começa e acaba no mesmo quadro entre prévia e exportação. A diferença do evento-alvo tem tolerância de um quadro. O revisor vê os quadros de prévia e final pelo mesmo relógio da timeline.
- Fazer o mesmo ensaio com fonte sem folga, material com velocidade ajustada, duas transições no mesmo item e um corte que cruza a borda de uma prévia. Conferir chave idempotente e recuperação de revisão.
- Contar operações e tentativas para mudar máscara, posição ou duração. Medir p50 e p95 com amostra repetida para comparação fria e cache. Os tempos isolados de 19,17 s e 16,08 s do A/B existente servem como observações iniciais.
- Na primeira rodada de uso, o diretor deve conseguir rever a passagem com os materiais existentes sem renderizar novamente os dois planos inteiros. A estética continua a cargo da direção e do espectador.

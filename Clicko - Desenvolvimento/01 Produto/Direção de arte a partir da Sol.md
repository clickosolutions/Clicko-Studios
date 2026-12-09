# Direção de arte a partir da Sol

Leitura editorial da peça final de ALTKID em 09/12/2026. Os tempos e as relações entre planos vêm das fichas locais e dos quadros do filme. As aplicações à Clicko são interpretações. O processo interno dos autores permanece desconhecido.

| Decisão | O que a Sol faz | O que investigar no próprio filme |
| --- | --- | --- |
| Briefing e conceito | Nos primeiros 19 s, mapa, jogo e computador permitem reconhecer evolução em objetos diferentes. A locução mantém a relação enquanto o material muda. | Definir a relação a descobrir. Se dois exemplos demonstram exatamente a mesma coisa, experimentar tirar um. |
| Pesquisa e matéria | De 29 a 43 s, mensagem reconhecível, spam, envelopes ilustrados e imagem de arquivo ocupam papéis diferentes. A passagem de superfície a volume faz sentir o acúmulo. | Para cada candidato, guardar o gesto ou propriedade que ele oferece. Conferir se arquivo, ilustração, captação ou interface acrescentam informação e como se passa de uma matéria a outra. |
| Cor, luz e composição | O azul abre espaço para os envelopes claros. Depois o arquivo aparece pequeno, cercado de preto. A mudança de densidade desloca o olhar do volume para a pessoa. | Comparar dois planos adjacentes em escala de celular. Descrever o primeiro ponto de atenção, a direção da luz e uma diferença de superfície que sobreviva à redução. Decidir onde a cor da marca terá mais força. |
| Tipografia e movimento | A frase inicial passa do pequeno texto isolado à palavra em movimento. A tipografia do preto perto de 57,5 s retém a atenção justamente quando desaparecem outros estímulos. | Escolher quando a palavra é o acontecimento e quando ela ocupa espaço que a ação precisa. Testar um plano mudo e um sem título. |
| Emenda e som | Entre 56 e 65 s, interface, frase isolada, formação do símbolo e aplicação têm momentos distintos. A queda no áudio precede a retomada. | Cortar sobre o ponto que o olhar acompanha. Testar a passagem em velocidade normal e ouvir separadamente. Ver se o ataque antecipa, confirma ou encobre a percepção. |
| Prova e acabamento | Entre 65 e 85 s, o destaque guia a leitura de uma ação de interface. No museu, perto de 91–97 s, o símbolo passa a ocupar um pedestal como os objetos anteriores. | Perguntar qual resultado ficou visível e como o final altera a leitura da abertura. Conferir o master na janela exata usada para julgar o tratamento. |

## Calibração com o acervo

No primeiro Hotspot, entre 7 e 13 s, o sinal muda de escala e a nova rede ocupa uma posição na lista que o espectador já conhece. A repetição preserva orientação. Em O passe invisível, entre 7 e 15 s, os passos de compra ficam legíveis, mas título, aparelho e fundo disputam as mesmas posições durante duas cenas. A hipótese de melhoria é variar distância, matéria e ponto de vista quando mudar o que o visitante tem a ganhar. Para uma demonstração procedural, preservar o mesmo enquadramento também pode ser a melhor decisão.

## Consulta pelos agentes

A API devolve os critérios e referências em capabilities.visualDirection na consulta de timeline. artReview reúne os diagnósticos das fichas na revisão consultada. O MCP entrega a mesma consulta e a direção via API do Claude recebe esses dados no contexto. Uma ficha selecionada que só descreve seu tratamento pede revisão da evidência visual. Dois quadros disponíveis demonstram que há material para comparar. O julgamento de harmonia exige observar os quadros e a passagem entre eles.

A comparação de intervenções propostas por diferentes diretores em um terceiro corte e a escuta em celular seguem abertas. A recuperação dos dados na API pode ser testada sem iniciar produção.

## Estudo integral da cópia de 104,255 s

A timeline inclui o índice em `visualDirection.referenceStudy`. A API autenticada atende `GET /studios/v1/video/art-studies/sol` com `decision` ou `at_ms`. O MCP expõe `consultar_estudo_de_arte`. Use a decisão `ensaio` para obter a interpretação integral. A direção via API pode solicitar as fichas `arte-sol/<id>` no catálogo. Cada segundo traz a leitura da imagem, voz aproximada, nível por quarto de segundo e quadros de mudança visual. O status missing identifica variantes, decisões ou momentos ausentes. No cofre audiovisual, abrir [[Sol - leitura integral de direção de arte]].

## Continuidade entre cenas e repertório de edição

A revisão editorial devolve continuity.joins com os itens adjacentes na mesma faixa de vídeo, o quadro da emenda, a transição tipada quando existe e os vínculos ao roteiro, prova, âncora visual e continuidade sonora dos dois lados. Se uma ficha está ausente ou seu trecho de roteiro mudou, a consulta mostra a lacuna. A revisão de estética continua a cargo de quem dirige.

O MCP oferece consultar_repertorio_motion. A API oferece GET /studios/v1/video/motion-guides com query ou guide_id. A direção via Claude acessa as mesmas fichas pelo catálogo. Há 12 fichas autorais de decisão e 7 guias técnicos redistribuídos sob MIT, com origem e revisão no catálogo. Os guias acompanham o backend. O ponto de entrada no repositório está em .claude/skills/clicko-direcao-motion/SKILL.md. O diagnóstico dos cortes existentes ficou no cofre audiovisual em [[Continuidade e direção de motion na Clicko]].

## Da decupagem à consequência visível

A ficha aceita motionProgression dentro de directionIntent. O diretor registra inheritedState, visibleChange, consequence e framingReason. A revisão da sequência expõe esses registros dos dois lados da emenda, as janelas de prova e o estado da observação da ação quando ela existe. sharesScene informa se a passagem ocorre dentro de uma mesma ficha. join_motion_progression_unrecorded indica quando falta registrar a progressão em algum lado com fichas. São anotações para orientar a revisão. O diretor escolhe o que mudar e verifica se a ação é percebida.

O repertório compartilhado por API, MCP e Claude orienta começar pela consequência, comparar composições em tamanho de celular e revisar o quanto a passagem se explica pela imagem e pelo som. Fichas anteriores continuam legíveis. Ver o caso Até a mesa no cofre audiovisual.

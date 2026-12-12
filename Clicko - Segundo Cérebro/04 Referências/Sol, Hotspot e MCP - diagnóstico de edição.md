# Sol, Hotspot e MCP — diagnóstico de edição

Revisão de 7 de dezembro de 2026. Evidência de [Estudo audiovisual da Sol](Estudo%20audiovisual%20da%20Sol.md), [Hotspot Meu ISP](Hotspot%20Meu%20ISP.md) e [Startup por dentro - comparação sonora](Startup%20por%20dentro%20-%20compara%C3%A7%C3%A3o%20sonora.md). Auditoria do fluxo local na branch Dev-Sparda. Nenhum corte novo foi produzido nesta revisão.

## Evidências e decisões

| Referência e trecho | O que está demonstrado | Decisão transferível | Como verificar |
|---|---|---|---|
| Sol, 19–56 s | Os envelopes acumulam e o enquadramento muda para a tarefa de uma pessoa. A abundância vira um problema com consequência visível. | Encenar a consequência antes de enunciar a tese. Buscar materiais por papel na cena: situação familiar, obstáculo ou prova. | Quem vê a sequência sem a locução consegue apontar onde o trabalho ficou travado. |
| Sol, 56–65 s | Uma frase no preto, recuo do som, formação de símbolo e entrada da interface se distribuem por vários momentos. O recuo está documentado por medição da mixagem final. | Dar um momento próprio à preparação, à virada e à prova. Dar prioridade a um evento visual e um evento sonoro por acento. | Em três pontos de pausa, pedir o que a pessoa esperava, o que viu mudar e como explicaria a relação. |
| Sol, 65–104 s | A interface comprova a promessa em passagens distintas. O fechamento retoma a evolução da abertura com o símbolo como novo exemplar. | Conservar elementos do quadro para orientar a atenção quando só um estado mudou. Fazer o retorno transformar o significado da pista inicial. | O olhar localiza a mudança sem explicação extra. O espectador consegue relacionar começo e fim. |
| Hotspot, 7–13 s e 46–54 s | A forma do LED reaparece em novas escalas. A rede nova entra no celular. A marca fecha um motivo que já teve função. | Escolher um elemento reconhecível, transformá-lo quando a história muda e reservar uma pausa para a leitura da prova. | Ver a mesma tomada da frase com duas pausas e observar qual permite reconhecer o que entrou na lista de Wi-Fi. |
| Startup pelo MCP, quatro filmes de 24 s | O lote manteve três blocos de oito segundos. O detector na imagem reduzida sinalizou de 20,2 a 22,1 s com pouca variação por filme. A direção usou Pillow e exportou os elementos juntos em cada clipe. | Usar o ensaio como teste controlado de áudio. Para avaliar edição, começar de uma sequência com uma ação que atravessa a emenda, estabelecer pontos de ajuste e conferir o resultado em reprodução. | Comparar o antes e o depois da ação dentro da mesma geografia. Distinguir repouso deliberado de um quadro cujo conteúdo já foi todo entregue. |
| Startup pelo MCP, clique e compra, 13–14 s | O sinal retirado na prévia limpa corresponde à ambiência sintetizada isolada. O lote original passou nos limites de volume e pico. Hotspot e Startup usaram a voz de catálogo pf_dora, com diferenças de direção e síntese. | Começar de voz limpa, testar leitura e pausa com as mesmas imagens e acrescentar camada de ambiente por função. Conferir voz, música e textura isoladamente e no alto-falante de celular. | Comparar vozes em volume percebido semelhante. Pedir quais palavras se destacaram e onde a fala deu espaço à leitura. |

A comparação confirma que a metodologia, a escolha de cena e a capacidade de revisar contribuíram para a diferença. O Hotspot demonstra um pico de direção visual e sonora fora da Clicko. A consistência desse padrão em um fluxo editável pelo MCP ainda precisa ser observada. O estudo da Sol descreve o corte final. A divisão original de trilha, efeitos e ambiente ainda pede escuta e acesso a fontes independentes.

## O que transportar para um processo de edição

1. Definir a pergunta que uma pessoa formularia antes de saber a resposta. Trabalhar a sequência a partir de um fato concreto que permita ver uma consequência.
2. Decupar pela nova informação em cada plano. Identificar o que fica em quadro, o que muda, qual palavra recebe ênfase, qual material prova a afirmação e por quanto tempo a prova precisa ser legível.
3. Aprovar uma prévia simples com voz guia e silêncio planejado. Usar contraste, tamanho e posição antes de texturas, câmera elaborada ou 3D. Reservar movimentos elaborados para mudanças em que eles deixem uma relação mais fácil de perceber.
4. Tratar a voz como interpretação. Dirigir pronúncia, intenção, pausas e palavras de apoio por frase. Ouvir voz seca, depois voz com música e depois a mix completa. Guardar as tomadas e camadas escolhidas.
5. Criar duas soluções de corte para a virada com as mesmas informações. Examinar se a ação ainda é legível no celular e se a pessoa consegue descrever a descoberta.
6. Revisar abertura e fechamento juntos. Uma forma que volta só é uma conclusão quando sua função atual esclarece a imagem anterior.

## Implicações para o editor da Clicko

A montagem do MCP admite clipes, enquadramento, legendas, mixagem e transições simples. O caminho de timeline do Estúdio tem controle de camadas, keyframes e composição. Há um contrato separado para grafos de motion, com projeções de dados. A cobertura do fluxo completo pelo MCP precisa ser demonstrada com o renderizador real. Referências de código: `mcp-server/clicko_studios_mcp.py`, `backend/app/routers/studio_video.py`, `backend/app/domain/studios/timeline_editor.py`, `backend/app/providers/studios/timeline_ffmpeg.py`, `backend/app/domain/studios/motion.py`.

- Conectar a timeline editável ao MCP. O diretor precisa ler camadas e capacidades, aplicar alterações sobre uma revisão, renderizar um trecho e comparar alternativas. Reutilizar os contratos existentes.
- Promover objetos e eventos a referências estáveis. A entrada da rede em quadro deve poder mover com ela o marcador de som e a ênfase visual. Se um evento for cortado, a revisão deve destacar a decisão de som que perdeu a origem.
- Usar o runtime programático para composição personalizada. O caminho atual aceita Node ou Python e produz até 300 quadros por pedido. Para continuidade, testar trechos contíguos da mesma composição em relógio comum. Guardar cena-fonte, dependências e parâmetros junto com os renders.
- Reduzir o trabalho de revisão. Uma mudança de texto, pausa ou emenda deve reaproveitar os materiais e as cenas que não foram afetados. Prévia por intervalo, versões A/B e inspeção rápida de voz, trilha e efeitos são parte do fluxo de direção.

## Prova proposta

Escolher uma sequência curta com uma única tese e dois estados claramente verificáveis. Testar duas emendas com a mesma locução e os mesmos materiais. Revisores que ainda não conhecem a tese descrevem primeiro o que mudou, depois por que mudou. A conferência técnica registra se som e imagem permaneceram sincronizados após uma revisão de tempo, quantas operações o agente precisou refazer e se a revisão anterior continuou reproduzível. Repetir em dois briefings distintos antes de atribuir o resultado ao fluxo da Clicko.

Em um exemplo de startup, os cinco cliques são um conjunto visível, dois se tornam pagamentos e três param na etapa anterior. A mesma posição liga ação e resultado. É uma ilustração hipotética. O teste pergunta quais ações viraram compra e qual dado ainda falta para escolher a próxima mudança.

## Referências

- [Sol - decisões editoriais](Sol%20-%20decis%C3%B5es%20editoriais.md)
- [Hotspot Meu ISP](Hotspot%20Meu%20ISP.md)
- [Startup por dentro - comparação sonora](Startup%20por%20dentro%20-%20compara%C3%A7%C3%A3o%20sonora.md)
- [Diagnóstico técnico do ensaio pelo MCP](../../../output/clicko-salto-sonoro/revisao-feedback/diagnostico.md)
- [Heer e Robertson, Animated Transitions in Statistical Data Graphics](https://idl.uw.edu/papers/animated-transitions)
- [Walter Murch, Stretching Sound to Help the Mind See](https://filmsound.org/murch/stretching.htm)
- [Muth e Carbon, The Aesthetic Aha](https://pubmed.ncbi.nlm.nih.gov/23743342/)

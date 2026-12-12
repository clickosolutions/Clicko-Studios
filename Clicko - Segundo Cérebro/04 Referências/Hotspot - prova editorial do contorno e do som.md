# Hotspot · prova editorial do contorno e do som

08/12/2026. Estudo preparatório de [Hotspot - investigação estética e transições](Hotspot%20-%20investiga%C3%A7%C3%A3o%20est%C3%A9tica%20e%20transi%C3%A7%C3%B5es.md). O norte é fazer o olhar acompanhar o papel até o portal e perceber que a resposta mudou de lugar. As provas têm quatro segundos e usam os materiais do primeiro filme. Foram montadas separadamente da Clicko para avaliar a ideia antes de planejar a implementação.

## Imagem

A · máscara reta (acervo local) · B · abertura pelo contorno (acervo local) · Comparação quadro a quadro (acervo local) · Marcas no material de origem (acervo local)

O quadro 78 do laboratório corresponde a 14,20 s no relógio do áudio do filme. A janela usa os quadros 71 a 84, com 12 quadros de folga no plano do papel e 35 na cabeça do plano do portal. Antes de escolher um ponto de contato, a decupagem confirmou que a mão ainda toca o cartão no quadro 69 e já saiu no 70. O centro do papel percorre cerca de 18 pixels na prévia de 540 × 960 ao longo da passagem. A borda do cartão está disponível como referência durante toda a janela. Um ensaio que queira atribuir a mudança à mão precisa começar mais cedo e comparar o efeito da mudança de tempo num par próprio.

| Quadro | Evidência pretendida em B |
|---:|---|
| 71 | O papel está inteiro e a pergunta segue legível no cartão. |
| 74 | Um trecho estreito abre junto à borda direita. O olhar ainda tem o texto do papel como referência. |
| 78 | A janela cobre a área onde estava o título do papel. O cabeçalho do portal aguarda a abertura superior. |
| 80 | Marca e cabeçalho do portal aparecem juntos. O botão segue coberto. |
| 81 | A área do botão pode aparecer depois da identificação do portal. |
| 84 | A imagem chega ao mesmo portal e fundo da referência, com tempo de leitura depois da passagem. |

A hipótese melhora a origem do movimento, porque a abertura começa no cartão. Nos quadros intermediários ainda aparecem partes do formulário dentro do papel. A passagem do fundo quente para o azul concentra contraste no final. São os pontos para julgar na reprodução inteira. As áreas anotadas medem cobertura geométrica, e a chance de leitura depende também de contraste, tipografia e tempo. O ganho estético e a leitura espontânea seguem para avaliação do espectador.

## Som

As três versões usam a mesma imagem do contorno, as mesmas tomadas de voz, a mesma trilha, a mesma ambiência e o mesmo contato sonoro. A referência foi recuperada da prévia anterior. A trilha de efeitos foi reconstruída no nível de eventos do mesmo material e conferida amostra por amostra contra o arquivo de foley existente. Assim foi possível mexer em cada evento sem alterar os outros.

| Escuta | Única diferença em relação à referência | O que observar |
|---|---|---|
| A | Cauda do papel termina a 14,37 s. O primeiro sinal do portal começa a 14,49 s. | O papel sustenta a passagem enquanto o portal responde depois. |
| B | Cauda do papel chega a zero em 14,20 s após uma saída de 33 ms. | O corte do som dá precisão ou interrompe a sensação de continuidade. |
| C | O primeiro sinal do portal entra a 14,167 s, um quadro antes da emenda. A cauda do papel segue como em A. | O som prepara a descoberta ou anuncia o portal cedo demais. |

A · referência (acervo local) · B · cauda encurtada (acervo local) · C · portal antecipado (acervo local)

As três faixas PCM têm pico de amostra de −6,11 dBFS e diferença máxima de 0,01 dB RMS. O vídeo das escutas foi copiado e tem o mesmo hash nas três. O áudio também é idêntico entre as duas variantes de imagem. Avalie A/B de imagem antes de abrir as escutas. Nas escutas, A é o ponto de comparação tanto para B quanto para C. A reação pode ser descrita em conversa.

## Evidência que informa a próxima decisão

- A abertura no papel é uma candidata para o recorte atual. A hipótese de responder ao gesto precisa de uma prova com a mão ainda visível.
- O intervalo protegido é o que vai da retirada do título antigo à leitura inteira do cabeçalho. O botão vem depois. O controle estético relevante é a ordem de leitura dentro da transição.
- Para o som, as duas mudanças permanecem independentes até a escuta. É possível ajustar imagem e som sem atribuir o efeito de um ao outro.
- A escolha editorial pode usar a reação à janela inteira, sobretudo se a abertura orienta o olhar ou parece uma caixa sobre o cartão. Os quadros servem para localizar a causa depois da exibição. [Medições e marcações](../../../output/meuisp-hotspot-pergunta/investigacao-transicoes/preparacao-contorno/medicoes-e-marcacoes.json)

# Entrega para Claude

## Antes de editar

Passe objetivo, público, formato, tese em uma frase, materiais de marca e duas ou três referências com trechos específicos. Em cada trecho diga o que vale estudar. Inclua a versão anterior quando a missão for revisão.

Entregue os arquivos ou links que Claude consegue abrir. O cofre guarda o contexto. Use [Sol - ALTKID](../04%20Refer%C3%AAncias/Sol%20-%20ALTKID.md), [Decupagem](../01%20Dire%C3%A7%C3%A3o/Decupagem.md) e os quatro guias de som para decidir quais notas entram no briefing.

## Briefing copiável

> Você dirige este filme. Escolha o gancho, a decupagem, o ritmo, os efeitos, a interpretação da voz e o desenho de som. O espectador deve conseguir explicar a tese ao final com palavras próprias. Use a referência para estudar a função dos cortes, dos movimentos e das pausas e proponha imagens e sons originais para este tema.
>
> Antes do corte final, mostre uma lista de cenas com entrada, saída, função, material e acontecimentos de som. Compare duas opções no trecho mais importante, mantendo o restante igual. Na revisão, informe em quais tempos o assunto fica reconhecível, a demonstração acontece e a consequência fica clara.
>
> Entregue os clipes autorais prontos, a mixagem final, as faixas separadas de voz, efeitos, trilha e ambiente quando existirem, e o plano de montagem. Mostre o que foi verificado no MP4 e registre o que ainda precisa de escuta ou teste com público.

## Montagem na Clicko

Envie os clipes prontos e a mixagem final para obter os IDs. Claude devolve o plano em JSON com a ordem dos clipes, início e duração em quadros a 30 fps e o ID da mixagem. A mixagem final tem a duração do filme. Incorpore legendas, composições e efeitos autorais ao clipe, quando fizerem parte da cena.

```json
{
  "aspect": "9:16",
  "clips": [
    {"assetId": "ID-DO-CLIPE", "startFrame": 0, "durationFrames": 60, "fit": "contain"}
  ],
  "audioAssetId": "ID-DA-MIXAGEM"
}
```

O fluxo vigente usa a exportação do briefing e a importação do plano. Termine com [Revisão de corte](Revis%C3%A3o%20de%20corte.md).


## Repertório no briefing exportado

Antes de baixar o JSON no Estúdio de Vídeo, marque os tópicos pertinentes em **Conhecimentos de direção para incluir no briefing**. Cada seleção vai no arquivo como técnica, exemplo, verificação e fonte. Para explicar uma tese com motion rápido, comece por decupagem e narração. Para rever a virada de um filme pronto, escolha o tópico que corresponde à dúvida e consulte o [Laboratório de direção audiovisual](Laborat%C3%B3rio%20de%20dire%C3%A7%C3%A3o%20audiovisual.md).

Em sessões externas, envie o JSON e anexe os trechos de referência ou notas locais de que Claude precisar. O arquivo exportado leva os resumos por inteiro. A ficha [Estudo audiovisual da Sol](../04%20Refer%C3%AAncias/Estudo%20audiovisual%20da%20Sol.md) e os MP4s locais precisam de anexos próprios quando fizerem parte da missão. Após a entrega, registre qual nota informou a escolha e o que o trecho mostrou em [Como a Clicko aprende com os cortes](Como%20a%20Clicko%20aprende%20com%20os%20cortes.md).


Quando o corte pedir uma referência adicional, consulte **Escolhas que vale levar aos próximos cortes** em [Pesquisa de direção audiovisual](../04%20Refer%C3%AAncias/Pesquisa%20de%20dire%C3%A7%C3%A3o%20audiovisual.md). Inclua a passagem de estudo e a decisão que ela ajuda a testar. Claude pode escolher outro caso se ele explicar melhor o problema. Consulte o [Laboratório de direção audiovisual](Laborat%C3%B3rio%20de%20dire%C3%A7%C3%A3o%20audiovisual.md) para montar a comparação.


## Quando o projeto pede pesquisa de roteiro ou decupagem

Comece pelo [Método de roteiro para anúncios e conteúdos](../01%20Dire%C3%A7%C3%A3o/M%C3%A9todo%20de%20roteiro%20para%20an%C3%BAncios%20e%20conte%C3%BAdos.md). Leve ao Claude a pergunta inicial, a evidência disponível e a mudança que a pessoa deve explicar. Anexe as passagens pertinentes da [Pesquisa de roteiros para anúncios e conteúdos](../04%20Refer%C3%AAncias/Pesquisa%20de%20roteiros%20para%20an%C3%BAncios%20e%20conte%C3%BAdos.md) e ofereça um contraponto quando outra ordem da história puder servir. O Claude escolhe o gancho, a estrutura e o que será revelado em cada cena.

Abra [Técnicas de decupagem na prática](../01%20Dire%C3%A7%C3%A3o/T%C3%A9cnicas%20de%20decupagem%20na%20pr%C3%A1tica.md) quando o problema for espaço, gesto, comparação, reação ou transição. Em [Estudos práticos de decupagem](../04%20Refer%C3%AAncias/Estudos%20pr%C3%A1ticos%20de%20decupagem.md), selecione a sequência parecida e peça que Claude proponha a cobertura, o quadro de entrada, o quadro de saída e o estado que deve ficar legível. Em sessão externa, envie as notas e os quadros relevantes junto ao briefing.


## Roteiro e técnicas no Estúdio de Vídeo

O briefing baixado inclui a pergunta que sustenta o filme, a escolha que muda cada cena e a evidência que deve ficar legível. Em **Objetivo do roteiro no briefing**, escolha um formato quando ele já estiver definido. A opção inicial deixa o Claude decidir com base no briefing. Os formatos oferecem exemplos e comparações de gancho ou revelação.

Em **Técnicas práticas de decupagem**, selecione o problema que o filme enfrenta. Espaço e cobertura ajudam a situar a ação. Continuidade e foco ajudam a preservar o olhar na troca. Tempo e interface ajudam a demonstrar mudanças. Passagens entre imagem e som ajudam a localizar o gesto e a virada. Os exercícios viajam dentro do JSON. Consulte [Técnicas de decupagem na prática](../01%20Dire%C3%A7%C3%A3o/T%C3%A9cnicas%20de%20decupagem%20na%20pr%C3%A1tica.md) e [Estudos práticos de decupagem](../04%20Refer%C3%AAncias/Estudos%20pr%C3%A1ticos%20de%20decupagem.md) para a versão completa.

Na revisão, registre de que decisão de roteiro o filme partiu, que quadro comprova a mudança e qual resposta espontânea apareceu na primeira exibição. Use [Modelo de aprendizado](../05%20Modelos/Modelo%20de%20aprendizado.md) para guardar o resultado.

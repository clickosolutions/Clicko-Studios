# Clicko · Do roteiro à prova visual

05/12/2026 · Plano de implementação e validação com o acervo existente.

## Resultado esperado

Ao abrir uma cena, o diretor consegue responder o que o público deve descobrir, quais imagens tornam essa descoberta possível, onde estão os trechos úteis e quanto tempo a descoberta tem para acontecer no corte. Uma mudança de roteiro, material ou montagem deixa visível o que precisa ser revisto. O diretor decide a tese, a cobertura, o ritmo e os efeitos. A Clicko liga essas decisões aos arquivos e à versão do corte.

A homologação usa a referência da Sol, os dois cortes de Startups e Volta. Consiste em ler, anotar, buscar, vincular e revisar esses materiais dentro da Clicko. Os resultados são registros e pareceres em texto. As chamadas ao Claude e a geração de vídeo ficam fora desta entrega.

## Decisões que o acervo permite testar

| Caso | O que o espectador precisa perceber | O que a imagem permite verificar | Comportamento a validar na Clicko |
|---|---|---|---|
| Sol · 38–56 s | Receber mensagens e começar a tarefa são dois momentos diferentes. | Envelopes acumulados perto de 38 s, pessoa aos 43 s, notificações aos 48 s, mensagem aos 53 s. A escala muda do sistema para a tarefa. | Uma decisão pode precisar de vários planos, com funções distintas. O painel mostra de que imagem depende cada inferência. A Sol entra como referência de estudo. |
| Startups inicial · 12–24 s | O resultado mudou de 3 de 20 para 14 de 20. | A unidade de comparação se repete. As objeções ajudam a entender que a oferta mudou. | Ligar os dois estados à mesma prova de comparação. A ficha distingue resultado observado da hipótese sobre sua causa. |
| Startups releitura · 13–23 s | O resultado melhorou e o teste deixou a causa em aberto. | O gráfico está legível aos 15,50 s, a pergunta aparece no preto aos 17,50 s e preço e entrega retornam aos 18,50 s. | A ficha exige duas observações ligadas. A revisão mostra quando a primeira sai de cena e quanto tempo transcorre até a segunda voltar. |
| Volta · 11–33 s | A versão certa recupera o orçamento que estava faltando. | O mesmo campo aparece vazio e depois preenchido. Por volta de 33 s, a pilha de versões retorna com a versão certa destacada. | Vincular os estados antes e depois à mesma âncora. Registrar a relação da pilha do início com a do fechamento. Uma alternativa que esconda o campo fica identificada na revisão. |

Os tempos são pontos observados nas cópias estudadas. A função editorial é uma interpretação. O momento em que uma pessoa de fato entende depende de avaliação na primeira exibição. O cofre audiovisual reúne as fontes em **Estudo audiovisual da Sol**, **Sol — decisões editoriais**, **Sol, Startups e Volta — diagnóstico de direção** e **Modelo de decupagem e som**.

## Conceito da ficha de cena

Cena é uma unidade de compreensão. Ela pode usar um plano, vários planos, uma locução sobre planos diferentes ou um objeto retomado mais adiante. A ficha começa com uma pergunta simples e cresce apenas quando a cena exige. Três campos bastam para o primeiro rascunho.

- **Descoberta.** O que o público já sabe, o que precisa entender agora e o que fica em aberto. Associar a ficha ao trecho exato do roteiro. Nos anúncios, referenciar a promessa e suas condições no contexto comercial do projeto.
- **Prova visual.** Descrever o gesto, objeto, estado ou relação que precisa ficar visível. Registrar o que a imagem permite concluir e que inferência exigiria outra evidência. Uma ilustração, uma metáfora ou uma captura de interface têm funções diferentes de uma demonstração. Cenas de contexto, gancho ou atmosfera podem registrar sua própria função sem receber uma afirmação artificial.
- **Decisão de direção.** Ao escolher materiais, indicar a função de cada um, a âncora que deve continuar reconhecível e o que precisa chegar antes ou depois. Acrescentar fala, texto, pausa ou som quando influírem na leitura. Um elemento pode cumprir funções diferentes em cenas diferentes.

**Ficha preenchida · Releitura de Startups, 13–23 s.** Até a virada, a pessoa sabe que dois testes tiveram resultados diferentes. A nova descoberta é que duas condições mudaram juntas. A prova compara 3 com 14 na mesma unidade e mostra preço e horário lado a lado. A pergunta no preto funciona como mudança de expectativa. A revisão verifica se o tempo entre a comparação e a volta das variáveis exige mais memória do que o corte suporta. A ficha registra qual informação merece permanecer legível. O diretor decide se isso pede continuidade visual, retomada ou outra cobertura.

## Fluxo dentro do Estúdio

1. **Escrever a descoberta durante o roteiro.** Abrir **Decupagem** no projeto, selecionar o trecho e criar uma ficha. Um mesmo trecho do roteiro pode alimentar várias fichas. A ordem das fichas pode mudar e seus IDs permanecem. A edição do texto salva nova versão e sinaliza vínculos que dependiam do trecho anterior.
2. **Buscar pela necessidade da cena.** A ficha preenche o contexto da busca. Em Volta, “mesmo campo de orçamento, vazio e preenchido, com contexto do documento” é mais útil do que “documento”. Separar as buscas por condição observável e por tratamento, como close, espaço para texto ou duração disponível. O diretor pode editar todos os termos.
3. **Comparar materiais sobre os próprios arquivos.** Mostrar candidatos escolhidos pelo diretor, miniatura ou prévia, trecho útil, descrição, procedência e situação de uso. Em notas breves, registrar o que cada candidato mostra e o que falta. Exibir quando a descrição é só metadado da biblioteca. Um resultado pode ficar como referência, alternativa, escolhido ou lacuna. A Sol permanece consultável no estudo. Material escolhido precisa estar vinculado ao projeto pelo fluxo autorizado, sem copiar bytes já cadastrados.
4. **Decupar por função.** Para um material escolhido, marcar ponto de entrada e saída no original, função no encadeamento, estado visível e âncora. A proposta pode registrar um plano de situação, uma ação, um detalhe, uma consequência ou uma reação conforme o problema. Ligar a escolha ao trecho do corte quando houver montagem. Anotar a janela legível, a chegada da fala ou texto e o que compete com a leitura.
5. **Verificar na Revisão de sequência.** Abrir a janela do MP4 existente a partir da ficha. Usar imagem, mixagem, transcrição disponível e texto anotado no relógio da revisão. Marcar a entrada da pista, o momento em que a evidência ficou legível e o próximo estímulo relevante. Registrar decisão **preservar**, **reconsiderar** ou **evidência insuficiente**, com um trecho e um motivo. Uma nova exportação pede revisão das anotações ligadas à anterior quando o arquivo mudou.

## Implementação por entregas

| Ordem | Implementar | Como dar por concluído |
|---|---|---|
| **1. Ficha e versões** | Ampliar o Estúdio de Vídeo com uma ficha curta por descoberta. Usar o caminho existente de salvar a revisão do documento. Proposta inicial é um bloco tipado e versionado em `composition.narrative`, validado somente quando presente. Preservar a leitura de projetos antigos. Recuperar alterações concorrentes pelo controle de revisão do documento. | Em um projeto de ensaio dos cortes existentes, criar três fichas, reabrir e recuperar ordem, IDs e texto. Alterar uma tese e localizar quais escolhas precisam de revisão. Um projeto anterior à ficha continua abrindo pelo fluxo normal. |
| **2. Busca no acervo e seleção** | Aproveitar o catálogo de ativos do workspace. Reusar da busca interna os campos de função editorial, descrição, enquadramento, ponto focal e movimento, quando existirem. Na primeira versão, usar termos, filtros explícitos e ordenação determinística. Mostrar por que um item apareceu e permitir busca manual e indicação de lacuna. Onde só houver MP4 consolidado, usar marcação do trecho no original. | Um diretor recupera no acervo o gráfico, os cartões e as regiões pertinentes do documento, por termos ou inspeção do original. Um candidato de outro projeto só pode ser usado conforme o vínculo autorizado. Um ativo de outro workspace fica inacessível. Um material com uso restrito pode ter ficha de referência quando permitido e fica fora da seleção para montagem. |
| **3. Vínculo entre fonte, roteiro e corte** | Separar ID estável da ficha do índice dos clipes. Referenciar o trecho de roteiro com ID e versão. Guardar asset ID, checksum, faixa de tempo de origem e função por candidato. Guardar o intervalo de revisão com ID e checksum da exportação. Quando houver plano de montagem, projetar a origem para quadros a 30 fps, usando o recorte e a sobreposição do clipe. O MP4 existente usa seu tempo real no player. | Conferir os pontos de 15,50 s, 17,50 s e 18,50 s de Startups. Abrir os estados de Volta e o retorno da pilha. Testar o cálculo da projeção com corte, reordenação e transição, em memória. Se houver dois clipes na transição, manter a contribuição de ambos explícita. Se houver apenas MP4, apontar o trecho exportado e deixar a origem individual indeterminada. |
| **4. Revisão rastreável e pesquisa adicional** | Aproveitar o JSON e o player da Revisão de sequência para vincular as observações à ficha e ao arquivo analisado. Confirmar procedência e direito de uso ao importar uma fonte nova. Preparar os candidatos externos como referências com URL e condição de uso. Começar com indicação manual de links quando houver lacuna. Busca externa automática fica como evolução após a busca interna provar valor. | Os pareceres indicam a ficha e a versão do arquivo. Substituir um material ou retirar permissão dispara aviso preciso e preserva o histórico. Fechar as quatro linhas da tabela de casos com parecer e evidência. Confirmar que o ensaio usa apenas os originais e que não houve chamadas de geração, montagem ou modelo. |

## Validações que evitam conclusões erradas

- **Prova factual e intenção visual são campos separados.** Em anúncio, a fonte da alegação pertence ao contexto comercial. Uma animação pode pôr em evidência uma alegação verificada. Termos de elegibilidade, validade e condições continuam vinculados ao registro comercial. Na dúvida, a ficha marca a lacuna e dá espaço para o diretor reformular.
- **Intervalos precisam de endereço.** Um tempo de origem pertence ao ativo e seu checksum. Um tempo final pertence ao corte ou à exportação. Se o roteiro, a ordem, a duração ou o arquivo mudar, recalcular apenas as projeções que o motor consegue determinar. A decisão antiga continua acessível como histórico.
- **Confiança da busca é diferente de qualidade editorial.** Começar com uma lista avaliada manualmente para cada caso. Registrar se pelo menos um trecho útil aparece nos cinco primeiros resultados quando existe no catálogo e tem descrição suficiente. Medir também buscas sem resultado, quantas alternativas foram verificadas e quantos vínculos ficaram sem prova. Com poucos casos, publicar os resultados por caso.
- **A verificação humana deve distinguir leitura de descoberta.** Na releitura, perguntar quais duas coisas mudaram e o que ficou por descobrir. Em Volta, perguntar o que voltou e qual imagem provou isso. Comparar as respostas de primeira exibição com a leitura prevista, quando houver espectadores disponíveis. O teste técnico de sincronização demonstra acesso à evidência e ao instante. Para aferir compreensão, registrar a resposta espontânea do espectador.
- **O sistema preserva a autoria.** Uma ficha pode apontar uma lacuna ou sugerir uma busca. O diretor pode manter a escolha, experimentar outra cobertura ou mudar a hipótese. Registrar o motivo e a versão. Uma ficha incompleta continua editável e assinalada.

## Primeira entrega utilizável

Construir uma ficha reabrível, selecionar um intervalo de material existente, vinculá-lo a uma descoberta e saltar para a Revisão de sequência. Validar Startups e Volta manualmente. Essa fatia permite comprovar o trajeto completo entre a intenção e a evidência. Depois ampliar a pesquisa, as alternativas, a cobertura de som e a projeção quando houver um plano de montagem. O mesmo registro poderá futuramente acompanhar o briefing do Claude ou entrar na consulta por ferramenta, com os candidatos, trechos selecionados e decisões anteriores.

### Validação da primeira entrega

As fichas foram salvas e reabertas em três projetos de ensaio no perfil DEV. No Chrome, o atalho abriu Startups inicial em 12–24 s, Startups releitura em 13–23 s e Volta em 11–33 s. A API conferiu os arquivos originais e devolveu 48, 40 e 88 janelas de áudio. A revisão permitiu navegar até os quadros de 21 s, 15,50 s e 28 s. As verificações de código passaram com TypeScript e nove testes de API. O ensaio custou US$ 0.

### Validação da busca no acervo

No Chrome, três consultas recuperaram o intervalo esperado em primeiro lugar. Em Startups inicial, a comparação por grade abriu 12–24 s. Na releitura, a comparação por gráfico, preço e entrega abriu 13–23 s. As duas buscas recuperaram os dois cortes pelo dado comum de 3 e 14 compras e ordenaram primeiro o que correspondia aos demais termos. Em Volta, a função de consequência recuperou o campo de orçamento em 11–33 s como único resultado. Os resultados vieram de fichas preparadas a partir do acervo. O ensaio conferiu a prévia do original, a seleção, a gravação do intervalo, o salto para a revisão e uma lacuna após uma busca vazia. Custo de API de US$ 0.

### Validação dos vínculos de roteiro e montagem

No Chrome, os dois cortes de Startups e o Volta foram ligados a trechos de roteiro e reabertos nos intervalos 12–24 s, 13–23 s e 11–33 s dos MP4 existentes. A releitura foi conferida aos 15,50 s, 17,50 s e 18,50 s. A revisão do trecho de roteiro criou a versão 2. A ficha permaneceu vinculada à versão 1 até a seleção explícita da versão 2.

No rascunho, a evidência de 13–23 s da releitura ocupou os quadros 105–405, com sobreposição do plano anterior entre 105 e 120. Após a reordenação, a mesma evidência passou a 0–300. A posição recalculada e o roteiro vinculado reabriram no projeto. A validação usou os arquivos existentes e um plano salvo em JSON, sem processamento de montagem. Custo de API de US$ 0.

### Validação das observações da revisão

Os registros de Startups inicial (12–24 s), Startups releitura (13–23 s) e Volta (11–33 s) reabriram depois de recarregar o projeto. Cada registro guardou a ficha, o SHA-256 do MP4, o parecer e as marcações de texto. Ao vincular o corte inicial no mesmo intervalo de 13–23 s da releitura, o Estúdio mostrou o aviso de mudança e abriu uma revisão separada, com a anterior preservada no histórico. O ensaio conferiu os originais e usou US$ 0 de API.

### Validação do cadastro de referências externas

Uma busca sem resultado abriu o cadastro em cada uma das três fichas. As referências de teste recarregaram com URL, condição de uso e nota. Foi possível editar uma referência sem alterar as demais. Os três MP4 mantiveram seus intervalos e versões na Revisão de sequência. O Estúdio registrou os links como referências de consulta. O ensaio do cadastro manual não acessou as URLs nem gerou vídeo. Custo de API de US$ 0.

### Validação da busca externa pelo Estúdio

Na ficha de Startups inicial (12–24 s), a consulta padrão usou gráfico, comparação, resultados e unidade extraídos da lacuna. Os termos refinados retornaram um exemplo de gráfico comparativo. Na releitura (13–23 s), o catálogo devolveu um diagrama de teste para estudar a apresentação da hipótese. Em Volta (11–33 s), devolveu uma captura de histórico de revisão para estudar a forma como as alterações são exibidas. O Chrome reabriu as três fichas com os metadados reais e manteve a condição de uso como permissão a confirmar. O teste usou apenas a busca pública e a revisão dos MP4 existentes. Custo de API de US$ 0.

### Validação dos momentos da cena

As quatro fichas reabriram com 12 marcas nos MP4 existentes. Em Startups inicial (12–24 s), as marcas registraram a repetição da unidade de comparação. Na releitura (13–23 s), o gráfico, a pergunta e a volta dos cartões ficaram a 15,50 s, 17,50 s e 18,50 s. No Volta (11–33 s), marcou-se o campo vazio, o orçamento disponível no histórico e a volta da pilha. Na Sol (38–56 s), a sequência reabriu com envelopes, pessoa, notificações e mensagem. O player saltou para cada marca e o Estúdio mostrou os intervalos. A interpretação segue registrada como parecer editorial. Custo de API de US$ 0.

### Validação da comparação de materiais

Os dois cortes de Startups foram salvos na mesma ficha com suas evidências e lacunas. O corte inicial conserva a unidade de contagem. A releitura explicita a pergunta causal e precisa retomar os valores depois da virada. Em Volta, os 24–30 s mostram o orçamento recuperável, enquanto os 11–33 s fornecem também o campo vazio e a volta da pilha. As duas comparações reabriram com as prévias dos MP4 originais. Escolher a releitura na ficha de Startups manteve os dois candidatos e tornou visível o aviso da revisão anterior. Custo de API de US$ 0.

### Validação da decupagem com vários planos

Os três planos de Startups colocaram em sequência a grade do corte inicial, a pergunta no preto e o retorno dos cartões da releitura. No rascunho salvo ficaram nos quadros 0–60, 54–84 e 84–144, com sobreposição de seis quadros. A janela de leitura da grade foi projetada nos quadros 15–53. Volta conservou três intervalos do MP4, 11–14 s, 26–30 s e 32–33 s, para tratar o campo vazio, o conteúdo disponível e a volta da pilha. Os seis planos reabriram com suas funções e janelas. O ensaio salvou apenas dados de decupagem e um rascunho de montagem. Custo de API de US$ 0.

### Decisão de direção e uso de material externo

A ordem dos planos de Startups foi alterada pelo backend e voltou a aparecer no Estúdio em modo de consulta. Salvar a ficha na interface conservou a sequência. Em Volta, o WebM de demonstração de histórico do Wikimedia Commons foi importado após registro das condições de uso. Os bytes entregues coincidiram com a versão publicada. O mesmo vínculo em uma repetição conservou o ID do arquivo. O plano de ensaio aceitou o vídeo, depois recusou o uso quando a condição passou a somente referência. Nenhum vídeo novo foi gerado. Custo de API de US$ 0.

### Medição da busca e consulta interna de decupagem

As mesmas dez consultas foram executadas antes e depois do ajuste, com seis anotações manuais sobre os originais. Um resultado contou como útil quando apresentou um intervalo previsto no gabarito e disponível para vínculo. A busca passou de 5/8 para 8/8 nos cinco primeiros resultados. Os oito acertos finais apareceram na primeira posição. Os ganhos foram nas consultas por perguntas e hipóteses, orçamentos vazios e envelope acumulado. Dos dois casos sem material, um retornou vazio e o outro trouxe o documento de Volta ao pedir uma assinatura eletrônica. Esse falso positivo ficou registrado para avaliar a busca em amostra maior. Nenhum resultado entre os cinco primeiros veio sem intervalo nesta rodada. [Consultas e gabarito](../../benchmarks/studios/editing/scene-material-search-pt-br.v1.json).

O Estúdio deixou de exibir a consulta dos planos. O backend de direção continuou devolvendo os três planos de Startups com suas posições. O ensaio usou os MP4 existentes e custou US$ 0 de API.

### Preparação da primeira exibição

O [protocolo de coleta](../../benchmarks/studios/editing/primeira-exibicao.md) alterna a ordem de uma versão de Startups e de Volta para cada sessão. A página local pede primeiro o relato espontâneo e depois a evidência que sustentou a leitura. As quatro ordens foram conferidas no Chrome com os MP4 originais e exportação de JSON. A coleta com espectadores e a interpretação das respostas permanecem abertas. Custo de API de US$ 0.

A consolidação foi verificada com uma pasta vazia e com exportações sintéticas para testar familiaridade, ordem da sessão, duplicidade e preservação do relato. O arquivo de leitura cega fica separado do mapa que revela os cortes. A contagem local de respostas humanas continua em zero.

### Primeira sessão recebida

Uma sessão incluiu Startups inicial e Volta. A avaliação de Startups registrou compreensão percebida e ficou inconclusiva sobre o que foi compreendido. A resposta sobre Volta registrou incompreensão sem localizar o ponto da quebra. A etapa seguinte mantém o relato espontâneo e esclarece a pergunta de detalhe. A coleta ainda precisa incluir a releitura de Startups e mais respostas de Volta para verificar se o sinal se repete.

Na revisão de quadros do MP4 de Volta, o orçamento começa a preencher no histórico entre 26,25 s e 26,75 s. Aos 28 s aparece “Restaurar esta versão”. Aos 29 s, “Restaurado · 17:58” confirma a ação. A pilha dos 33 s fecha o motivo visual. A hipótese para um futuro A/B é voltar ao enquadramento da proposta ativa logo após o comando, com o campo preenchido e tempo para ler.

### Segunda sessão recebida

A pessoa declarou já ter visto Volta e a releitura de Startups. Em Volta, a dificuldade voltou a aparecer. A resposta não indicou onde a pessoa perdeu o fio. Em Startups, a pessoa reconheceu o ciclo e citou o final, relatou depender de conhecimento prévio e considerou a edição rápida. A melhora entre as tentativas e a incerteza sobre a causa ficaram ausentes do relato.

A consolidação local conta duas sessões e duas respostas elegíveis de primeira exibição, uma para o Startups inicial e uma para Volta. A releitura tem um retorno qualitativo de quem já a conhecia.

### Encerramento da coleta e decisões de edição

A coleta foi encerrada com os dois formulários disponíveis. A frequência de relatos de incompreensão em Volta dá prioridade à confirmação visual da restauração, sem localizar a quebra por si só. Na releitura de Startups, reconhecer o ciclo no final e relatar ritmo alto dá prioridade à retomada da prova na virada. O inicial conserva a comparação por unidade como referência editorial. A amostra permite ordenar hipóteses e deixa a comparação entre versões inconclusiva.

Na revisão dos arquivos originais, foram fixadas duas propostas. Em Volta, mostrar a proposta ativa com o mesmo campo preenchido entre 29,50 e 31,40 s. Na releitura de Startups, preservar a pergunta no preto e retomar de 18 a 20 s o gráfico de 3 e 14 em 20 com preço e entrega juntos. Manter a composição para a conclusão e o próximo teste. As fichas devem distinguir a disponibilidade da evidência da inferência que o público consegue formular. O ensaio A/B depende de outra versão. A etapa atual terminou com revisão de quadros e decisões editoriais.

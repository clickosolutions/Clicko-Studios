# Direção por cena e intercâmbio audiovisual na Clicko

## Objetivo

Permitir que o diretor, via MCP, formule uma prova visual, escolha como executar a cena, compare alternativas e publique a revisão escolhida. A Clicko guarda a montagem, os materiais, as decisões e o histórico. O mesmo fluxo deve servir ao compositor nativo, à captação e às ferramentas externas, com US$ 0 em serviços pagos na homologação.

## Decisões de arquitetura

- A timeline canônica continua sendo a montagem principal. Os projetos externos permanecem editáveis nos aplicativos de origem.
- Usar a ficha de cena, o acervo, a fila, a revisão, o A/B e o exportador atuais. Uma alternativa externa produz alterações de clipes utilizáveis pelo A/B existente. Preparar uma alternativa preserva a montagem salva.
- Fixar revisão, relógio, intervalo, alvo, formato, origem, checksums, fontes e versão anterior. Uma revisão antiga fica consultável. Antes de usar na montagem atual, o diretor reconfirma a posição e a versão.
- As perguntas editoriais e os diagnósticos orientam a decisão. O diretor escolhe o tratamento, a ferramenta, a duração, o som e o resultado.
- Blender roda em processo isolado, com imagem identificada, dependências do projeto, janela limitada, cancelamento ou prazo e saída validada. Cavalry e Resolve Free entram por arquivos. A integração comercial com catálogos usa somente o acesso disponível e permitido.

## Etapas e critérios

| Etapa | Implementação | Evidência de conclusão |
| --- | --- | --- |
| 1. Decisão editorial | Acrescentar à ficha os estados de expectativa, prova, material, ritmo e como revisar. A consulta reaproveita decupagem, roteiro, evidências, escuta e fichas da Sol. | Salvar uma ficha de um trecho existente, projetá-la no relatório do MCP e recuperar as decisões enquanto se navega pela timeline. |
| 2. Intercâmbio por cena | Exportar briefing de trabalho e manifesto. Registrar por revisão o projeto-fonte e os retornos de imagem e som. Validar o relógio, a janela, a geometria, o alfa declarado e os arquivos antes de publicar. | Duas alternativas da mesma janela ficam disponíveis. O diretor consegue baixar o projeto-fonte e recuperar os mesmos checksums. A tentativa divergente ou obsoleta recebe um diagnóstico. |
| 3. Revisão e aplicação | Entregar alterações limitadas aos clipes informados. Usar comparação A/B, promoção explícita, exportação e histórico existentes. Incluir fontes externas em pacotes editáveis. | Em frames decodificados, o trecho retorna à posição certa. As pistas alheias permanecem consistentes. A montagem anterior continua recuperável. |
| 4. Blender | Aproveitar a execução isolada disponível no código legado e conectar à direção atual. Preservar o .blend, os parâmetros e o resultado no mesmo fluxo. | Rodar um plano técnico a partir de um .blend controlado, conferir quadro, transparência, cancelamento e repetição do pedido. Testar a disponibilidade real do ambiente. |
| 5. Cavalry, Resolve e acervo | Entregar fluxos documentados de exportação/importação com arquivos, incluindo composição, OTIO, WAV e procedência do material. Buscar por função e reaproveitar a busca externa já disponível. | Validar os contratos de mídia no laboratório e abrir os pacotes nos aplicativos quando estiverem disponíveis. Registrar as limitações de cada formato e de cada licença. |
| 6. Homologação | Usar material já existente e testes dedicados. Atualizar devlog, roadmap e os dois cofres com o resultado observado. | Publicar os resultados locais, custos externos e pendências de homologação por aplicativo. |

## Revisão editorial

Na Sol, por volta de 38 s, o acúmulo se torna evidência. Entre 56 e 65 s, a pausa, a revelação e a entrada da interface ocupam momentos diferentes. A ficha guarda a decisão transferível, a prova que o diretor espera enxergar e a pergunta que ele faria após a primeira exibição. Medições de quadro, continuidade, duração e áudio confirmam execução. A compreensão e a qualidade estética dependem de julgamento editorial.

## Entrega

As novas ações ficam no backend e no MCP, com uso do player existente para A/B. As primeiras provas são técnicas e usam acervo existente. A homologação local deve distinguir a execução real de cada aplicativo da validação do intercâmbio por arquivos.

## Estado verificado em 08/12/2026

- **Direção, intercâmbio e aplicação.** A API e o MCP registram a ficha, o projeto-fonte, o retorno e as operações por clipe. A prova com material existente confirmou a troca, a restauração da revisão e o áudio idêntico no A/B. A importação de WAV e a conversão sem perdas de PNG com alfa passaram nos testes.
- **Blender.** O laboratório Windows executou o Blender 3.4.1 em Docker, com 12 quadros sobre a tomada já existente de Cheguei. A exportação OTIO incluiu o .blend com bytes idênticos ao original. Um render de 180 quadros em andamento foi cancelado em 1,56 s, sem ativo de saída. A fila do ambiente publicado permanece pendente.
- **Cavalry e Resolve.** Intercâmbio de arquivos implementado e formatos testados na Clicko. A importação e a reexportação nos dois aplicativos seguem pendentes. A documentação atual informa que o Cavalry 2.7 ou posterior está sem CLI. O Resolve Free usa a rota de intercâmbio, enquanto a Blackmagic lista a integração programática na edição Studio. [Cavalry CLI](https://cavalry.studio/docs/applications/cavalry-cli/) · [Resolve por edição](https://documents.blackmagicdesign.com/SupportNotes/DaVinci_Resolve_Studio_21_Features.pdf)

### Continuação da homologação

- **Fila Blender no laboratório.** O worker atestado consumiu `studio.media.blender` com PostgreSQL, Redis e armazenamento S3. O renderizador esteve sem rede e separado das credenciais da Clicko. O teste repetiu o pedido, decodificou 12 quadros com alfa, verificou o checksum e cancelou outra execução em 0,344 s após o processo do Blender iniciar, sem publicar o ativo do trabalho cancelado. A ativação no ambiente publicado continua pendente.
- **Resolve.** O OTIO para Resolve aponta para uma cópia MOV ProRes 4444 de cada WebM com alfa usado na timeline. O manifesto preserva os caminhos e checksums da cópia e do original. O teste abriu o OTIO com a biblioteca OpenTimelineIO. Falta abrir e reexportar no DaVinci Resolve. O aplicativo está ausente neste computador e o download oficial disponível solicita cadastro. [Codecs do Resolve](https://documents.blackmagicdesign.com/SupportNotes/DaVinci_Resolve_Studio_21_Supported_Codec_List.pdf)
- **Cavalry.** A versão 2.8.1 está instalada. O primeiro acesso requer login no Canva para testar a importação e a reexportação. A versão documenta importação de WebM com alfa e um MCP local com o aplicativo aberto. O fluxo pode usar a assistência no desktop e retornar o .cv e a mídia pela ficha. A renderização independente continua no fluxo de arquivos até a prova no aplicativo. [Primeiro acesso](https://cavalry.studio/docs/getting-started/sign-in/) · [Cavalry 2.8.1](https://cavalry.studio/docs/tech-info/release-notes/2.8/2-8-1-release-notes/) · [MCP no Cavalry](https://cavalry.studio/docs/tips/ai-automation-with-claude/)

### Verificação antes de abrir uma produção

A chamada `status` do MCP informa em `timeline.sceneExchange.tools` o modo de trabalho de cada ferramenta antes da criação do projeto. Blender aparece como fila local, fila isolada disponível para envio ou intercâmbio por arquivos. Cavalry e Resolve aparecem como intercâmbio por arquivos. Esse status indica o transporte que a Clicko pode usar no ambiente consultado.

Em 08/12/2026, um MCP real em stdio acessou o Estúdio local com uma cópia do projeto técnico de Cheguei. Foram recuperados a ficha e a revisão atual, o retorno com a versão anterior reconhecida e os dois lados do A/B. O manifesto confirmou a janela de 12 quadros e o áudio em 48 kHz. O pacote já existente reabriu no OpenTimelineIO com 54 quadros. A verificação consumiu US$ 0 e preservou a revisão, sem projeto novo nem renderização nova.

A montagem local pelo MCP está liberada para a etapa de planejamento de produção. O perfil de teste aceita faixas importadas e estava sem sintetizador de voz habilitado. A fila no ambiente publicado e a ida e volta no Cavalry e no Resolve continuam pendentes para os trabalhos que escolherem essas rotas.

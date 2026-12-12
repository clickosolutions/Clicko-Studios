# Estúdio de Vídeo

**Fluxo principal.** O usuário preenche o briefing e envia os materiais. Em **Direção audiovisual**, pode pedir uma revisão ao Claude pela API, conferir tempos, gerar prévias de emenda, comparar mixagens e renderizar cenas programáticas. O histórico guarda os dados de cada revisão. O motor FFmpeg da Clicko monta os clipes preparados e entrega o MP4 no projeto. A importação de um plano permite enviar as escolhas do Claude ao motor.

## Motion local no Claude Code

Em 03/12/2026, 75 guias foram instalados localmente em `.claude/skills`, com origem e revisão em CLICKO-SOURCE.txt. Abrir o Claude Code na raiz do repositório e consultar /skills. Exemplos de comandos incluem /bang-motion, /cinetic e /motionmaxxing. O briefing exportado e a API não carregam esses arquivos automaticamente. OpenChatCut requer aplicativo próprio. A instalação dos guias não instala motores, serviços ou dependências de renderização.

| Etapa | Responsabilidade | Código |
|---|---|---|
| Briefing e materiais | Criar projeto, anexar clipes prontos e faixa de áudio, importar o plano e acompanhar o resultado | [VideoAssemblyStudio.tsx](https://github.com/vexel-bot/res/blob/main/src/studios/video/VideoAssemblyStudio.tsx) |
| Autenticação | Encaminhar a chamada com o contexto autorizado de conta e cliente | [proxy.ts](https://github.com/vexel-bot/res/blob/main/server/studios/proxy.ts) |
| Admissão | Receber `POST /studios/v1/video/documents/{id}/assemblies`, validar a revisão e os materiais, e enviar o trabalho à fila | [studio_video.py](https://github.com/vexel-bot/res/blob/main/backend/app/routers/studio_video.py) · [timeline_editor.py](https://github.com/vexel-bot/res/blob/main/backend/app/services/studios/timeline_editor.py) |
| Montagem | Preparar os clipes na ordem e no enquadramento pedidos, concatenar com FFmpeg e aplicar a mixagem | [Motor de montagem](https://github.com/vexel-bot/res/blob/main/backend/app/providers/studios/assembly_ffmpeg.py) · [Worker de mídia](https://github.com/vexel-bot/res/blob/main/workers/media-cpu/Dockerfile) |
| Entrada de materiais | Validar o conteúdo, vincular o arquivo e reconciliar reenvios | [studio_assembly_materials.py](https://github.com/vexel-bot/res/blob/main/backend/app/routers/studio_assembly_materials.py) |
| Entrega e acervo | Listar materiais e exportações de projetos atuais e antigos com as permissões originais | [studio_archive.py](https://github.com/vexel-bot/res/blob/main/backend/app/routers/studio_archive.py) · [assets.py](https://github.com/vexel-bot/res/blob/main/backend/app/routers/assets.py) |

O Claude define a ordem, os intervalos de origem e a duração em quadros a 30 fps. Uma cena com motion chega como clipe pronto. A faixa opcional de áudio contém a mixagem final, com a duração do filme.

Ao criar o projeto, escolha a proporção vertical, horizontal ou quadrada. O briefing usa essa proporção como sugestão de montagem. O plano importado mantém a escolha editorial final. Envie MP4, MOV, WebM, WAV, MP3, FLAC ou M4A. Cada arquivo aceito já volta vinculado ao projeto, e o lote continua caso algum arquivo falhe. A prévia e a exportação aceitam até 100 ms de diferença na faixa de áudio.

## Edição pelo MCP, sem API paga

Veja [[Auditoria de emendas na Clicko]] para o levantamento de transições do motor, os limites de mídia nas bordas e a proposta a partir do primeiro corte do Hotspot.

### Transições entre clipes

Pelo MCP, consulte `consultar_folgas_emenda` na revisão atual e escolha dois clipes de vídeo contíguos na faixa de imagem. A consulta informa o quadro do corte, a cauda do plano esquerdo e a cabeça do direito. O dissolve e a revelação por máscara precisam da cabeça do direito antes do corte e da cauda do esquerdo após o corte. A passagem pelo preto usa os trechos já visíveis da saída e da entrada.

Envie a operação para `simular_emenda`, `comparar_timeline` ou `editar_timeline`. Reutilize o mesmo identificador para ajustar uma transição, ou envie `remove_transition` com seu identificador. A simulação mostra o intervalo afetado e a alteração de imagem. O corte, os itens e o relógio do áudio ficam nas posições já editadas.

```json
{
  "kind": "set_transition",
  "transition": {
    "id": "revelacao",
    "trackId": "imagem",
    "leftItemId": "papel",
    "rightItemId": "portal",
    "kind": "dissolve",
    "beforeFrames": 7,
    "afterFrames": 7,
    "easing": "linear"
  }
}
```

A transição usa fontes de vídeo opacas na imagem base sem transformação própria do clipe. Para revelar com uma borda entre as duas imagens, use `kind: "reveal"` com `mask: {"direction": "bottom_to_top", "edgeAtCut": 0.57, "feather": 0.01}`. A máscara pertence à emenda. `edgeAtCut` é a fração já percorrida no quadro do corte. Nesse exemplo, a borda está a 43% do quadro contando do topo. A suavização ocupa 1% da altura. A curva da borda mantém o movimento contínuo ao cruzar o corte. O diretor escolhe o enquadramento, a direção e a margem de leitura. A posição da borda é manual.

O pacote OTIO carrega o dissolve linear como transição nativa quando os dois clipes podem compartilhar a mesma faixa. Para a revelação por máscara, passagem pelo preto ou curva suavizada, o ZIP inclui a janela composta. O manifesto da Clicko conserva os parâmetros originais para reedição.

### Motion por camadas

Novos projetos criados pelo MCP usam `modo="motion"` por padrão. Projetos de clipes usam `modo="montagem"`. O agente dirige a sequência, seleciona materiais e decide a versão. A Clicko conserva a timeline, o histórico de ajustes e o relatório por projeto.

1. Consulte `status` e `consultar_timeline`. O inventário inclui arquivos enviados, cenas programáticas, faixas e prévias com sua procedência. Use `buscar_materiais_de_cena` para encontrar uma prova visual pela função na sequência.
2. Salve a composição com `editar_timeline`. Para corrigir uma camada, envie a revisão e apenas suas alterações. Use a mesma chave para repetir uma operação cuja resposta se perdeu. Um conflito pede nova leitura da composição.
3. Use `previa_timeline` ou `comparar_timeline` para rever até dez segundos. Ambas as versões partem da mesma revisão. Escolha o trabalho vencedor em `editar_timeline`. Uma prévia fica no histórico e a entrega final sai por `exportar_timeline`.
4. Na pista de marcadores, ligue um evento ao `itemId` e ao `itemFrame` de um objeto. Use `eventId` e `eventOffsetFrames` no intervalo de um título ou destaque. Na ficha de som, use `eventAnchor` para ligar um efeito ao mesmo evento. O recorte de um evento sinaliza a ligação afetada.
5. Inspecione voz, trilha e efeitos em faixas separadas. Registre intenção, palavra de apoio e tomadas da fala na ficha de som. Use `relatorio_edicao` para conferir tempos e revisões e `registrar_avaliacao_edicao` para guardar a primeira exibição.

### Montagem profissional e revisão A/B

1. Use `simular_emenda` para ver as posições que mudam. O motor aceita divisão, inserção, exclusão com ou sem fechamento, substituição, ripple, roll, slip e slide. Use `split_audio` para separar o som original e deslocar o começo ou o fim da fala independentemente da imagem. A simulação, a gravação e a prévia seguem as mesmas regras.
2. Use `comparar_timeline` com a ficha de som e, quando necessário, as funções das faixas independentes. O mixer resolve os eventos sobre cada alternativa. Uma mixagem já anexada pode pedir atualização se o gesto mudar. A prévia entrega a janela pedida e preserva o contexto necessário para calcular os movimentos.
3. Consulte a comparação pelo MCP ou abra a seção de comparação A/B do Estúdio. As alternativas mantêm o mesmo quadro na troca. O player permite avançar quadro a quadro, repetir a janela, ouvir o diálogo isolado e comentar no quadro atual. A aplicação ou a restauração cria uma revisão auditável.
4. Fixe as versões das sequências na montagem principal. Cada sequência mantém o tempo próprio, as tomadas, seus intervalos de origem e seus vínculos. Para um primeiro nível de aninhamento, o motor avalia separadamente o total de itens e as camadas ativas por quadro. Uma mudança em outra sequência permite reutilizar a prévia de uma janela intacta.
5. A mixagem calcula fronteiras a 48 kHz pelas taxas racionais de 24, 25, 30, 24000/1001 e 30000/1001. Após exportar a revisão escolhida, use `baixar_timeline_editavel` para obter OTIO, materiais, faixas, legendas, marcadores, manifesto e trechos renderizados com margens quando necessários. O XML de montagem rápida segue disponível.

As duas prévias técnicas de seis segundos usaram arquivos do Hotspot e de Startup em um projeto de teste. A imagem mudou nos quadros 60 e 56. O título e o ataque do efeito coincidiram nos quadros 65 e 61. A voz entrou no quadro 15 nas duas versões e o stem de voz teve o mesmo checksum. O pacote reabriu com a biblioteca OpenTimelineIO. A homologação no DaVinci Resolve depende de uma instalação do editor. Consulte o [[Devlog]] e o [plano de montagem profissional](../../docs/plans/2026-12-07-clicko-montagem-profissional.md).

Cenas de Canvas, GSAP ou Three podem manter a transformação entre janelas. Use `startFrame`, `frames` e `totalFrames`. Calcule o movimento a partir de `SCENE_START_FRAME` mais o quadro local. Os PNGs continuam numerados a partir de zero. Os parâmetros opcionais ficam em `SCENE_PARAMETERS`. A disponibilidade depende do runtime informado em `status`.

### Direção editorial no MCP

1. Grave a versão do texto com `salvar_trecho_roteiro`. Em `salvar_ficha_cena`, relacione a fala, a pergunta que a cena abre, o estado reconhecível, o material que comprova a mudança e o limite da conclusão. Ligue o arquivo, o recorte e os itens da montagem. Quando faltar uma imagem, use a função editorial e a consulta sugerida em `buscar_materiais_de_cena`.
2. Vincule os marcadores de prova e resposta e, quando houver, o item de texto. Declare a janela planejada de leitura. `consultar_direcao_editorial` mostra o intervalo que sobreviveu ao recorte e o momento de cada entrada. Ele sinaliza prova encurtada, resposta antecipada e roteiro ou fonte desatualizados. Aceita um trabalho concluído para rever o tempo da alternativa A/B. As fichas da Sol ficam disponíveis pela mesma ferramenta.
3. Salve as intenções da voz, palavras de apoio, pausas, trilha, efeitos e ambiente em `ficha_de_som`. Em `comparar_timeline`, use `escolha_som_a` e `escolha_som_b` para variar os grupos da ficha ou as tomadas da mesma frase. A audição usa os ganhos derivados das medições de cada tomada. Faça a escolha no plano de som e mixe a revisão escolhida.
4. Dê a duas fichas a mesma chave de motivo, com `setup` e `return`. O relatório mostra as posições e os sentidos declarados. A direção avalia se o retorno muda a leitura do início.
5. Com `registrar_avaliacao_edicao`, guarde o relato da primeira exibição e, se medido, em que quadro a pessoa fez a descoberta. O relatório cruza esse quadro com a resposta do corte avaliado. A amostra de público agrega apenas relatos de espectadores que desconheciam o assunto. Auditorias editoriais ficam no histórico.

Para buscar a ação de uma ficha, preencha `actionRequirement` com `{subject, action, initialState, result}`. Anote o que foi observado em outra ficha com `observedAction` e a janela de `evidence`. Chame `buscar_materiais_de_cena` com `cena_id` da ficha que precisa da prova. A busca prioriza correspondências entre os termos dos quatro campos e retorna acesso, janela, checksum e campos faltantes. `missing_evidence` sinaliza ausência de uma correspondência completa nas anotações, e `candidate_unavailable` identifica correspondência sem acesso à montagem. Consulte a janela antes de escolher. Uma atualização de intervalo ou relógio desvincula uma observação anterior omitida na edição. A busca textual por função continua disponível. Veja [[Devlog]].

Use `salvar_ficha_cena` para guardar as fontes em `alternatives`. Em `consultar_decupagem_cena`, leia a revisão, os planos, os intervalos e o acesso às alternativas. Use `salvar_decupagem_cena` para ordenar os planos com seus recortes e funções. `intent` registra o modo de continuidade, a âncora e as funções necessárias. `continuityNote` documenta o que atravessa a emenda. A consulta aponta material indisponível, funções que ainda faltam e emendas sem anotação. Depois de inserir o material na timeline, a mesma consulta mostra a posição do recorte e da janela de leitura. Use `timelineItemId` para indicar qual ocorrência conta quando a fonte se repete. A montagem e a verificação visual ficam a cargo do diretor.

Para revisar uma virada, adicione `pause` em `editorialDecision` com `mode`, `questionMarkerId` e `resumeMarkerId`. O marcador de resposta permanece separado. Em `comparison`, registre como prova os trechos que contêm os dados necessários à comparação. Em `anticipation`, registre a preparação anterior à pergunta e use `proofHoldFrames` quando houver um tempo de reconhecimento planejado. `consultar_direcao_editorial` devolve `pauseReview` com os quadros da pergunta, retomada e resposta. A comparação indica lacunas na prova mapeada. A antecipação confere a preparação antes do recuo. A conferência usa as anotações e os marcadores da revisão e serve de apoio à revisão visual do diretor.

### Composição visual editável

1. Salve uma composição com `editar_composicao_cena`. Use coordenadas lógicas de 540 × 960 e relógio a 30 fps. A saída rasteriza a geometria na resolução pedida. O agente escolhe a câmera, a profundidade das camadas e o que permanece fixo na tela.
2. Construa uma ação com formas, imagens, texto, luz e trajetos. Um `group` compartilha posição, rotação e escala com seus filhos em `parentId`. As posições dos filhos são deslocamentos em relação ao centro do grupo. `pivot` usa coordenadas de 0 a 1. `path` percorre uma polilinha com `pathProgress`. O keyframe de destino aceita `bezier` com os quatro controles temporais. Use `maskLayerId` para recorte por alfa, `maskOnly` para ocultar a arte da máscara e `transparent` para compor sobre uma tomada em movimento.
3. Para colocar a cena na timeline, informe `compositionRevisionId` no clipe de vídeo ou sobreposição. O relógio atual aceita cortes em quadros de uma timeline de 30 fps com reprodução 1×. O backend fixa a versão e resolve os quadros necessários em FFV1. Guardar outra versão da composição deixa intacta a referência fixada pelo corte.
4. Use `consultar_composicao_cena` para inspeção e `comparar_timeline` para comparar duas revisões com a mesma montagem. Em `alteracoes_b`, altere `changes.compositionRevisionId` do item. Aplique a alternativa escolhida por `previa_escolhida`. A troca muda a referência editável, preservando tempo e áudio independente.
5. A prévia rápida usa `qualidade="draft"`. Use `qualidade="detail"` para julgar bordas e tipografia em resolução integral. O master de motion passa por normalização SDR BT.709. O cache usa as curvas que afetam a janela, materiais, fontes e perfil. A revisão mostra intervalos de pouca mudança visual para conferir se são pausas de leitura ou falta de ação.
6. Use `motionLayerId` na ficha para identificar o elemento a seguir e consulte a cobertura em `consultar_direcao_editorial` com o trabalho de render. A ficha continua guardando o que o objeto faz e a consequência. O pacote OTIO inclui as definições das composições e o trecho do master para reprodução fora da Clicko.

A revelação na pista de imagem aceita `mask.direction="radial"`, `center` e `centerEnd` normalizados. Reserve folga nos planos ao redor da emenda. Uma composição transparente pode permanecer em outra pista, sobre as duas tomadas, com sua própria trajetória. `renderizar_janela_cena` continua disponível para inspecionar uma composição separadamente.

#### Ancoragem a uma superfície filmada

Use `surfaceKeys` em um `group` raiz. A largura e a altura definem o plano editável que contém a arte. Cada chave guarda `frame` e `corners` na ordem superior esquerda, superior direita, inferior direita e inferior esquerda. As coordenadas são normalizadas no enquadramento de saída. Use o mesmo relógio, recorte e proporção da tomada. As chaves são interpoladas por quadro. O compositor detecta geometrias dobradas e mantém filhos, texto e máscaras internas no plano.

Vincule a composição transparente como sobreposição. Para telas verdes ou azuis, use `preparar_superficie_chroma` no MCP com o material do projeto, o intervalo de origem e a região onde o objeto se move. A ferramenta devolve `surfaceKeys` e um `matteAssetId` com a versão da fonte. A preparação preserva a revisão da montagem. Em desenvolvimento, instale `backend/requirements-surface-tracking.txt` no ambiente da API. A imagem da API usa o mesmo arquivo de dependências.

1. Use os cantos no grupo raiz e o matte numa pista de máscara `luma` da sobreposição. Ambos começam no quadro zero local do trecho analisado. Ponha a entrada no mesmo ponto em que o quadro de origem aparece na montagem.
2. Se a borda da tela ainda deixar um filete, compare projeções com e sem margem. Se sobrar cor nas extremidades do matte, compare a expansão em zero e em um pixel. Confira a silhueta dos dedos quadro a quadro antes de expandir mais.
3. Compare no MCP mantendo tomada e som. Entre no meio do gesto para verificar a sincronia. Para superfícies sem chroma, marque os cantos em quadros de referência e forneça uma máscara de oclusão separada.

A montagem compõe apenas os trechos de origem usados na prévia ou no master. Ocorrências de uma mesma composição que compartilham quadros reaproveitam a renderização. Usos separados mantêm suas próprias janelas. Emendas incluem as folgas exigidas de cada clipe.

### Direção e intercâmbio por cena

1. Na ficha existente, use `directionIntent` para guardar `expectation`, `discovery`, `evidenceToSee`, `materialToFind`, `rhythmAndSound`, `viewingQuestion` e `referenceDecision`. Vincule os clipes de imagem em `timelineItemIds`. Consulte a ficha e o diagnóstico pelo MCP. A lacuna escrita pode orientar uma busca por material mesmo quando a cena já tem uma prova em uso.
2. `preparar_intercambio_cena` devolve o manifesto com as opções de ferramenta, intervalo, taxa de quadros, dimensões, alvos e checksums. Se houver destino, entrega ZIP com as mídias. Declare fontes adicionais no pedido quando fizerem parte da composição. Use `baixar_timeline_editavel` a partir do master para obter a sequência OTIO completa, fontes e imagens de referência.
3. Abra a cena no aplicativo escolhido. No Cavalry, guarde o .cv ou .cvc de origem. No Resolve, guarde o projeto, a timeline ou a composição exportada. Faça picture sem som a partir do relógio do manifesto. Para uma sequência PNG, compacte somente os quadros numerados consecutivamente na raiz do ZIP. Para áudio, use um WAV PCM de 48 kHz por clipe, com os efeitos e a voz em pistas separadas. Preserve as folgas de emenda na mídia e use `sourceStartFrame` para apontar onde a ação usada começa dentro do retorno.
4. Em `registrar_retorno_cena`, envie um arquivo por alvo na ordem de `targets`, com o projeto-fonte para Blender, Cavalry ou Resolve. Declare `alpha` de acordo com a mídia. Use `parentExchangeId` para encadear variantes. Caso a imagem carregue áudio original habilitado no corte, separe-o antes de substituir a imagem. O retorno gera operações de substituição que preservam posição, duração, ganho, fades e os efeitos da timeline.
5. Envie as `operations` da alternativa em `operacoes_b` de `comparar_timeline`. Aplique o trabalho vencedor em `editar_timeline` com `previa_escolhida`. `consultar_intercambio_cena` mostra revisão de origem, histórico, estado na montagem e mídia editável. Ao exportar o master com o corte escolhido, o ZIP leva as fontes externas associadas.

Para executar o Blender localmente, construa a imagem com `docker build -f workers/craft/Blender.Dockerfile -t clicko-blender:local workers/craft`. A integração usa a fila local e funciona com o Craft desligado. Registre o .blend empacotado com `tool=blender`, `targets=[]` e `arquivos=[]`. Passe o comprovante em `renderizar_blender_cena`. O job usa imagem identificada, contêiner sem rede, janela de até 180 quadros e prazo de 15 minutos. Use `consultar_trabalho` ou `cancelar_trabalho` pelo ID. O render devolve o mesmo tipo de alternativa criado pela importação externa.

Para materiais de Pexels, Freesound e outros acervos já disponíveis em arquivo local, use `registrar_material_licenciado` com URL, comprovante, prazo quando aplicável e função editorial. A Clicko conserva o escopo por projeto. A busca local e a busca no Commons continuam acessíveis no MCP.

Antes de criar um projeto, o `status` do MCP lista o transporte disponível em `timeline.sceneExchange.tools`. A ficha usa a mesma verificação. `files` significa intercâmbio por arquivo e requer que o editor tenha acesso ao aplicativo para autoria ou acabamento.

#### Fila isolada do Blender

Use [docker-compose.blender.yml](<../../docker-compose.blender.yml>) no ambiente que já usa as outras filas isoladas dos Studios. Construa o worker de mídia com `workers/media-cpu/Dockerfile` e o renderizador com `workers/blender/Dockerfile`. A imagem base do renderizador é construída com `workers/craft/Blender.Dockerfile`; só o Blender é instalado por essa imagem base. Informe as imagens e seus digests. A API lê o estado atualizado do renderizador em um volume privado. O worker consome `studio.media.blender`, conserva o estado em PostgreSQL e registra a mídia no armazenamento de objetos. O renderizador lê o .blend e devolve quadros pelo volume. Ele roda sem rede, sem credenciais da Clicko e com execução automática do projeto desativada. Mantenha uma instância de renderizador por volume.

No fluxo de desktop, `baixar_timeline_editavel(editor="resolve")` cria MOV ProRes 4444 para os clipes WebM com alfa que entram na timeline e guarda os WebMs originais. O OTIO do pacote aponta para a cópia compatível e o manifesto lista os dois checksums. Para o Cavalry, em Render Manager escolha PNG de 8 bits e preserve os quadros numerados ao devolver a cena. O Cavalry 2.8.1 está instalado no laboratório Windows. A primeira sessão requer login no Canva.

### Parecer de produção por cena

1. Em `salvar_ficha_cena`, guarde `artDirection` com as propostas de arte, os quadros de estilo, a decisão aplicada da referência e a razão da escolha. O diretor seleciona o tratamento. A ficha aceita desenho 2D, 3D, captação, geração ou composição híbrida. Em uma opção, `compositionSource` fixa o identificador da revisão da composição por camadas ou do programa. O parecer recupera a fonte e os fingerprints das dependências. Use a decupagem para verificar a folga no intervalo anotado antes ou depois de um recorte.
2. Use `medir_pausa_sonora` com um MP4 ou uma faixa já vinculada ao projeto. Informe o instante da pergunta no relógio do arquivo com `sourcePauseStartMs`. A duração vem dos marcadores da ficha. Informe o tamanho das janelas vizinhas e, se fizer sentido, a queda alvo em dB para aquela produção. O recibo é ligado à revisão e ao checksum do arquivo. Comparações entre mixes devem usar o mesmo intervalo. A medida usa RMS e a percepção depende da escuta.
3. `consultar_producao_cena` reúne arte, fontes, cobertura, revisão de virada, medições de som, relatos de primeira exibição e custo do projeto. As métricas de processamento usam os 25 registros mais recentes consultados em cada histórico. Revisões antigas permanecem consultáveis e ficam identificadas como históricas na medição de som. O parecer aponta o que o diretor pode revisar e registra quando ainda falta primeira exibição.

### Montagem de clipes e histórico

No fluxo de clipes, congele a montagem com `montar_video`, salve as opções na ficha de som e aplique a mixagem com `remaster`. Use os IDs devolvidos pela direção para vincular os resultados. A experiência Startup por dentro validou quatro projetos, oito arquivos e reprodução comparativa em volume equivalente. Veja [[Devlog]].

Desde 05/12/2026, o servidor MCP `clicko-studios` ([clicko_studios_mcp.py](https://github.com/vexel-bot/res/blob/main/mcp-server/clicko_studios_mcp.py)) permite editar e exportar vídeos pelo Claude Code ou pelo Claude Desktop. O cliente faz o raciocínio editorial dentro da assinatura; a Clicko executa a montagem, as prévias e as renderizações na máquina local. A operação `claude` da direção, que usa `ANTHROPIC_API_KEY`, não é exposta.

- **Ferramentas:** `status`, `listar_projetos`, `criar_projeto`, `ver_projeto`, `enviar_material` (arquivo local até 1 GB, vinculado aos ativos do projeto), `ver_quadro` (imagem JPEG extraída com FFmpeg), `analisar_material`, `executar_direcao` (`timing`, `preview`, `mix`, `scene`, `template`, `decision`), `historico_direcao`, `montar_video` (espera o job e devolve o `assetId` do MP4) e `baixar_arquivo`.
- **Identidade:** o servidor assina o token da ponte com a chave local (`.codex-runtime/clicko-dev/bridge-key` ou `CLICKO_STUDIOS_BRIDGE_SECRET`), válido por 60 s, como identidade DEV (`ws-dev-clicko`, cliente `client-ws-dev-clicko`, papel Owner). Os projetos aparecem no app em `http://127.0.0.1:3018`. `CLICKO_MCP_WORKSPACE_ID`, `CLICKO_MCP_CLIENT_ID`, `CLICKO_MCP_USER_ID` e `CLICKO_MCP_ROLE` trocam a identidade.
- **Limite de segurança:** só aceita API dos Studios em loopback (`CLICKO_MCP_STUDIOS_ORIGIN`, padrão `http://127.0.0.1:8018`). Quem tem a chave da ponte age no ambiente; não exponha o servidor nem a chave fora da máquina. O MCP chama a API dos Studios diretamente, sem o Express, então não passa pelos créditos e licenças da governança; é um recurso de operação local.
- **Uso:** rode `npm run dev:local`. Na raiz do repositório, o Claude Code encontra o servidor em `.mcp.json` (`node scripts/mcp-studios.mjs`) e pede aprovação no primeiro uso. Dependência: `pip install -r mcp-server/requirements.txt` no `.venv` (`mcp==2.3.0`, SDK 2.x com `MCPServer`).
- **Fora do alcance sem API:** gerar filmagem, voz ou imagem por IA na nuvem. Cena programática e cartela exigem Docker e as imagens configuradas.
- **Verificação (05/12/2026, Windows):** cliente MCP real por stdio contra o `dev:local`: projeto criado, dois clipes e um WAV enviados, quadro visto, montagem com transição, legenda e trilha entregue (MP4 1080×1920, 3,0 s, com áudio) e salva; prévia de emenda bem-sucedida; operação `claude` recusada. Uma trilha 0,33 s mais longa que a montagem foi recusada pelo motor (`moneyprinterturbo_audio_duration_mismatch`), como esperado. `mcp-server/test_clicko_studios_mcp.py`: 5 testes.

## Briefing com repertório audiovisual

Selecione no projeto os conhecimentos de direção pertinentes e baixe `direcao-claude.json`. Os cartões escolhidos entram em `directionNotes`, com técnica, exemplo, verificação e fonte. A seleção vale para aquela exportação do projeto. O arquivo é autocontido para consulta dos cartões pelo Claude. As referências em vídeo ou fichas longas do cofre local podem acompanhar o briefing como anexos.

O arquivo inclui `scriptDirection` com a preparação da pergunta inicial, as evidências por cena e a verificação na primeira exibição. Em **Objetivo do roteiro no briefing**, escolha anúncio de resposta direta, conteúdo explicativo ou história de marca para incluir um exemplo e um ensaio A/B do formato. A opção **Claude define pelo briefing** é a inicial.

Abra **Técnicas práticas de decupagem** e marque os temas do corte. Cada tema selecionado vai em `decoupageNotes`, com exercícios, perguntas de revisão e fontes. O Claude recebe o texto necessário mesmo fora do ambiente local e escolhe como usar o repertório. As seleções de roteiro, direção e decupagem começam vazias quando se abre um projeto.

O Claude devolve as decisões editoriais em texto e a montagem no formato `assembly`. A Clicko aceita o objeto de montagem diretamente ou dentro da propriedade `assembly` de um JSON. O motor usa os IDs, os intervalos em quadros e a mixagem.

Os resumos de roteiro, decupagem e som estão em `scriptDirection.ts`, `decoupageTechniques.ts` e `directionNotes.ts` no diretório do Estúdio de Vídeo. Para ampliar o acervo, atualize as fontes e os ensaios no cofre audiovisual. Registre a evidência no aprendizado de produção.

O catálogo da direção por API inclui oito fichas da Sol com IDs `sol/…`. O índice informa a pergunta editorial e a finalidade. Ao escolher uma ficha com `ler_guia`, o histórico registra ID, fonte e SHA-256 do texto consultado. O cofre audiovisual tem o índice **Sol · Decisões editoriais** com o mesmo conteúdo. Quando uma ficha mudar, atualize o JSON versionado e o texto correspondente no cofre. O parecer de avaliação fica no cofre e o catálogo oferece as fichas de referência.

## Copy para anúncios em vídeo

Abra **Copy para anúncios em vídeo** no projeto. O estúdio usa público, objetivo, canal e duração do briefing. Quando a ideia veio de uma campanha vinculada do mesmo cliente, o cadastro da campanha pode preencher produto, oferta, calendário, canal e CTA sugerido. Esses dados servem como contexto. Afirmações confirmadas são registradas à parte, com fonte, condições e validade quando aplicável.

O tipo de oferta (produto, serviço ou evento) orienta a demonstração. O momento do público (descoberta, consideração ou decisão) orienta a abertura. Com contexto e evidência suficientes, **Gerar copy na Clicko** pede um ângulo, um corpo de copy e duas aberturas que testam uma única hipótese. A resposta deve citar uma evidência cadastrada, que a Clicko incorpora ao corpo. A qualidade argumentativa e as condições precisam ser conferidas ao revisar o texto.

**Salvar contexto e copy** guarda a revisão no dossiê do projeto. O briefing de anúncio leva em `commercialCopy` a versão salva, argumento, evidências, condições, CTA e, quando definida, a hipótese alternativa. Há uma indicação de copy pendente quando o formato é anúncio e faltam dados. O Claude dirige roteiro e realização, incluindo ritmo, montagem e som. Se precisar mudar a promessa, condições ou ação, ele pode propor a mudança comercial à parte.

O registro usa o serviço de copy versionada existente. A geração ocorre sob demanda em `POST /api/ai/generate-video-ad-copy` e usa o provedor KLIC com as permissões e a admissão financeira da Clicko.

## Direção audiovisual e histórico

- **Análise para decupagem.** Selecione um material anexado para detectar mudanças de cena, transcrever palavras e sugerir pausas entre falas. A análise usa o tempo do arquivo de origem e guarda a identidade dos bytes. Abra o relatório para ouvir uma pausa ou corrigir uma palavra em uma nova revisão. O Claude pode consultar intervalos do relatório e escolher como editar. A Clicko registra quais trechos ele consultou.

- **Voz e leitura.** Importe marcações junto ao campo `cues` do plano ou informe os intervalos no estúdio. Os quadros são absolutos na montagem. Envie `startMs` e `endMs` com os quadros mais próximos para preservar uma medição feita em milissegundos. A análise mede a fala e a permanência do texto de forma independente. Um intervalo vazio indica medição pendente. Confira a compreensão por escuta humana.
- **Prévia da emenda.** Escolha um corte e ajuste quantos quadros ver de cada lado, entre 1 e 90. A prévia usa o mesmo enquadramento e a mesma base de tempo da exportação. Uma versão anterior permanece disponível no histórico com a montagem analisada.
- **Som.** Defina faixa, entrada em quadros e ganho. Use **Ouvir na emenda selecionada** para testar duas mixagens com a mesma imagem e janela. O WAV dura exatamente o tempo da montagem. **Escolher mixagem** salva a justificativa, vincula a decisão à revisão que gerou o arquivo e aplica o áudio escolhido ao rascunho.
- **Trilha sob a fala.** Com voz e música em faixas independentes, gere a mixagem manual e outra com **Reduzir trilha durante a fala**. A voz aciona o ajuste na faixa de música. O ganho manual fica no plano. A redução, os parâmetros e a escolha de versão ficam no histórico. No ensaio local com a locução e a música do Café Aurora, a redução variou entre 4,45 e 6,13 dB nas duas frases medidas. O nível musical original voltou nas pausas medidas. A preferência do ouvinte continua por avaliar.
- **Fichas de decisão sonora.** A direção recebe no catálogo os títulos e finalidades das fichas `som/`. A ferramenta `ler_guia` abre a evidência, a decisão e o procedimento de revisão. A origem e o hash da ficha consultada ficam no histórico da sessão. A Clicko entrega as fichas como referências de direção.
- **Plano de som por cena.** A direção pode registrar intenção, foco, continuidade, direção de voz, entradas e saídas de camada, pausas e guias consultados. Na ficha, `anchor.sourceFrame` vincula uma camada ao quadro de origem de uma palavra ou gesto. O MCP projeta a entrada no rascunho, gera uma prévia WAV por janela de até 30 s ou a mixagem completa com faixas separadas opcionais. Sons com posição direta na montagem conservam essa posição. Um ponto recortado ou repetido exige decisão antes de mixar. O histórico guarda a ficha e as posições usadas. Uma ficha já renderizada pode ser restaurada a partir da revisão.
- **Biblioteca sonora.** A busca encontra faixas do projeto, som direto de vídeo e materiais com autorização no acervo. Pode usar função, duração medida e presença de voz declarada. O MCP extrai uma prévia WAV, vincula a faixa à versão e ao intervalo da origem e mede canais, taxa de amostragem, volume, pico e silêncio. A busca automática consulta referências do Wikimedia Commons se o acervo ficar sem opção verificada. Para importar, registre a permissão na ficha de cena.
- **Engenharia de som.** A mixagem aceita recorte na origem, duração, fades, repetição com emenda, panorama, curvas de volume e filtros de voz. A redução de ruído compensa o atraso do filtro. O recuo sob a voz pode abranger música, ambiente ou efeitos escolhidos. A exportação oferece faixas por grupo em WAV ou FLAC de 24 bits. A remasterização copia a imagem do corte, substitui o áudio e mede volume, pico, silêncios e compatibilidade de nível em mono.
- **Exportação comercial de som.** Com `commercialAudio` na montagem, o motor verifica as fontes de áudio na entrada e volta a conferi-las antes de renderizar. Uma mixagem derivada leva à verificação das fontes originais. Um material restrito ou com licença retirada impede o uso. Um som gerado entra no projeto com direito pendente até verificação.
- **Síntese de efeitos.** O MCP pode cotar e solicitar efeitos no ElevenLabs para ambientes permitidos. A cotação usa o preço máximo por crédito configurado. A geração verifica o teto da operação, o da produção e a admissão mensal. A chave da tentativa permite reabrir o mesmo resultado e uma resposta incerta conserva a reserva. O ensaio usa um fornecedor simulado.
- **Trilha sob encomenda.** `cotar_musica` e `compor_musica` usam a mesma reserva da síntese de efeitos. O pedido de uma trilha instrumental de 3 a 120 s registra o ID devolvido pelo ElevenLabs. A geração está desabilitada no perfil DEV; a cotação e a execução do contrato passaram com a API simulada e o arquivo de áudio verificado.
- **Busca profissional.** `buscar_musica_licenciavel` oferece prévias do Jamendo com licença pendente. Após obter o arquivo e a autorização, `registrar_musica_licenciada` salva a trilha com escopo no projeto, origem e comprovante. A Clicko recusa vincular a faixa a outro projeto e verifica a validade ao usar o material.
- **Teto de produção.** Quando o Owner ou Admin registra o limite, a direção do Claude, as chamadas de mídia do OpenRouter e os demais trabalhos vinculados que usam a reserva financeira compartilhada disputam o mesmo saldo. O caminho nativo do Anthropic verifica a reserva acumulada a cada turno. Cobranças e reservas abertas entram no total.
- **Cartela paramétrica.** Com o worker opcional configurado, escolha **Cartela de marca**, texto, proporção, duração e cores. O Revideo renderiza o clipe no projeto. O Claude pode pedir o mesmo modelo, escolher os parâmetros e incluir o clipe no plano. O modelo fica identificado na revisão.
- **Motion.** O renderizador recebe código Python ou JavaScript e faz um MP4 com os PNGs da cena. As tentativas registram código, imagem utilizada e arquivos resultantes. A imagem Linux contém Pillow, FFmpeg, Chromium e um cache de pacotes npm com versões e integridade no lockfile. Node pode instalar Three.js e GSAP automaticamente no contêiner offline. Ampliações do catálogo de bibliotecas exigem atualizar a imagem verificada. A cena programática enviada pelo painel exige papel Owner ou Admin e tem limite por hora por ambiente (`CLICKO_DIRECTION_SCENE_HOURLY_LIMIT`, padrão 10). Com `CLICKO_DIRECTION_CONTAINER_RUNTIME=runsc`, cenas e cartelas rodam no gVisor.
- **Claude.** O servidor entrega um índice curto, permite leitura de guias sob demanda e extração de quadros dos materiais do projeto. O [inventário](https://github.com/vexel-bot/res/blob/main/backend/app/services/studios/motion_catalog.json) distingue guias consultáveis, ferramentas externas e recursos com condições adicionais. A revisão registra os guias consultados, o plano proposto e o consumo. Com o renderizador habilitado, o Claude pode consultar versões, pedir uma cena e receber uma imagem da prévia. A análise de voz e mixagem usa marcações e escuta humana para conferência.

## Acabamento e exportação editável

Em **Direção audiovisual → Revisão de sequência**, selecione um vídeo do projeto ou uma exportação existente e abra uma janela de até 30 s. O navegador reproduz o original e usa o mesmo tempo para as anotações, as palavras de uma transcrição existente e o nível RMS da mixagem a cada 250 ms. Anote os textos já desenhados na imagem com início e fim. O JSON para download inclui o identificador e o checksum do vídeo, a janela, as medidas e as anotações da sessão. A revisão usa o arquivo existente, sem operação de montagem. Os textos desenhados na imagem são anotações manuais.

Em **Direção audiovisual → Fichas de cena**, registre a descoberta, a prova visual e a decisão do diretor. Uma ficha pode começar em rascunho e receber um trecho de até 30 s. **Revisar trecho** abre a janela pelo tempo do arquivo original e confirma o SHA-256 salvo. A API valida o vínculo e grava as fichas versionadas em `composition.narrative.sceneCards` com o controle de revisão do documento.

Abra **Busca por função editorial** para pesquisar os vídeos do projeto ou do espaço de trabalho. A busca usa termos editáveis derivados da prova e da descoberta, com filtro opcional de função. O resultado identifica as palavras encontradas, a origem e a condição de uso. Fichas anteriores oferecem intervalos anotados. Os metadados da biblioteca ajudam a encontrar o vídeo original para inspeção. O diretor pode abrir o original, selecionar um trecho e registrar o material que falta. Para adotar um vídeo da biblioteca, a API verifica o workspace, o checksum e a base de uso. O vínculo ao projeto e à ficha é salvo na mesma revisão, com os bytes já cadastrados.

A busca reconhece plurais regulares em português. A presença de um termo no resultado indica correspondência com a anotação do acervo. Use a prévia para conferir se o intervalo mostra a ação específica solicitada.

Em um resultado do acervo, use **Guardar para comparar**. A ficha pode reunir até seis intervalos de um ou mais vídeos. Em **Comparação de materiais**, ajuste os tempos e a função de cada trecho, registre o que mostra e o que ainda falta provar. A **Âncora visual** descreve o elemento que deve continuar reconhecível entre os trechos. As prévias podem ser abertas lado a lado. A situação de uso e a versão do arquivo são conferidas ao abrir a ficha. **Escolher este trecho** aplica o mesmo fluxo de vínculo do acervo e mantém as alternativas na ficha quando ela é salva.

A direção salva até doze planos complementares por ficha pela API `PUT /scene-cards/{cardId}/shots`. Envie a revisão esperada do projeto e os planos na ordem escolhida, com o ID do trecho da comparação, a versão de origem, o recorte, a função, o estado visível e a janela de leitura. A consulta fica no backend em `GET /scene-cards/{cardId}/shots` e na ferramenta `ler_decupagem` da direção. A edição da ficha preserva os planos. O plano de montagem salvo fornece as posições dos trechos e das janelas no relógio final. Para um MP4 consolidado, consulte a minutagem do arquivo.

Quando faltar material, descreva a lacuna em **Material que falta** e use **Referências externas da ficha**. A busca vazia oferece o atalho **Cadastrar referência externa**. Adicione o título, a URL e a condição de uso. **Permissão informada** pede uma nota com a fonte e os termos. Salve a ficha para registrar as referências junto da lacuna. Os links ficam disponíveis para consulta. Para levar um clipe à montagem, continue pelo vínculo de material do acervo e suas verificações de uso.

**Buscar referências externas** consulta imagens e vídeos do Wikimedia Commons com palavras da lacuna ou termos escolhidos pelo diretor. A função editorial ajuda a ordenar os resultados. Cada sugestão mostra a página de origem, a autoria e a licença declarada quando disponíveis. **Adicionar resultado à ficha** preenche o cadastro. Salve a ficha para registrar a seleção. A licença apresentada vem do catálogo e a condição inicial é **Permissão a confirmar** ou **Somente referência**, conforme os dados disponíveis.

Para referências do Commons no formato de link retornado pela busca, salve a condição **Permissão informada** e a nota com a fonte e os termos. Em seguida, use **Importar original para o projeto**. O backend confere a versão informada pelo catálogo e salva autoria, licença, condição de uso e checksum. A primeira versão aceita MP4, WebM e imagens PNG, JPEG e WebP de até 100 MB. Os vídeos podem ser escolhidos no plano de montagem. Caso a condição de uso seja retirada ou alterada, a montagem exige nova confirmação e a ficha conserva a referência.

Em **Trechos de roteiro**, salve passagens editáveis e vincule a ficha à versão que ela analisa. Ao editar a passagem, a versão nova fica disponível e a ficha continua exibindo o texto vinculado até a revisão explícita. Em **Relógio do intervalo**, use **MP4 do corte existente** para observar o tempo direto do arquivo consolidado. Use **Material de origem** com **Salvar plano de montagem** para calcular as posições no plano salvo a 30 fps. A ficha mostra cada ocorrência depois do recorte e assinala quando há sobreposição com outro plano. Salvar o plano atualiza o mapa da montagem e permite reabri-lo no projeto.

Ao abrir **Revisar trecho** pela ficha, use **Salvar observações na ficha** para registrar o parecer editorial, a observação e os textos em cena com tempo marcado. O histórico identifica o material, o SHA-256, o intervalo e o relógio analisados. A sessão recupera a última observação que coincide com esses dados. Ao trocar o material ou o intervalo, a ficha avisa e conserva a observação anterior no histórico. Cada salvamento acrescenta um registro à ficha sem alterar sua decisão de direção.

Em **Momentos da cena**, marque a pista, a prova visual, a virada ou o retorno no tempo atual do player. Também é possível digitar o instante exato. A lista ordena os momentos, mostra o tempo entre marcas e leva ao quadro correspondente. Salve as observações para registrar os momentos com a versão do arquivo. Eles também aparecem no histórico da ficha e no JSON da revisão.

O [ensaio de primeira exibição](../../benchmarks/studios/editing/primeira-exibicao.md) usa um formulário local à parte do Estúdio. O participante vê os cortes completos, relata o que entendeu e depois aponta o que sustentou sua leitura. O formulário exporta respostas por sessão. A classificação editorial fica com a equipe.

- O Claude escolhe se a emenda usa corte seco, fusão ou passagem pelo preto. A duração da transição fica no clipe que entra e é descontada do tempo final. Ajuste a mixagem a esse tempo.
- As legendas usam tempos do corte final, cor de fundo derivada da marca e fonte WOFF2 opcional do projeto. O Claude pode consultar as palavras corrigidas e receber sugestões de legendas para um clipe. Pode aceitar, reescrever ou reposicionar o texto.
- Com mixagem, o plano pode pedir alvo social de −16 LUFS, YouTube de −14 LUFS ou broadcast de −23 LUFS. O motor mede o MP4 entregue com tolerância de ±1 LU e teto de −1 dBTP. Os perfis são predefinições da Clicko.
- O Estúdio sinaliza preto, imagem estática e silêncio com horários. O Claude recebe a última checagem e pode inspecionar quadros antes de propor outra montagem. As marcações podem ser intencionais. Confira os intervalos antes de publicar.
- **Baixar sequência editável** entrega os originais, OTIO, XML FCP 7, plano e legendas quando presentes. SRT preserva texto e tempo. ASS guarda o estilo do MP4. Veja como religar os materiais no arquivo de instruções do pacote.

### Configuração da avaliação

1. Aplique a migração `0028_video_direction_revisions` no banco. O perfil DEV cria as tabelas no início.
2. Para cenas, construa `docker build -t clicko-direction-render:local workers/direction-render`. Configure `CLICKO_DIRECTION_RENDER_IMAGE` com o ID SHA-256 local da imagem em um host dedicado com Docker. A construção verifica a origem, a licença declarada, a versão e a integridade de cada dependência npm antes de preencher o cache. O estúdio passa o código e somente os materiais permitidos ao contêiner sem rede.
3. Para avaliação real, configure `CLICKO_DIRECTION_WORKSPACE_ID` e uma credencial server-side `ANTHROPIC_API_KEY` ou uma conexão Anthropic direta existente no mesmo espaço. O teste usa Claude Haiku 4.5 com tarifa padrão. A configuração padrão mantém US$ 2 entre voz, cortes e som. Para a avaliação A/B autorizada em US$ 3, configure `CLICKO_DIRECTION_BUDGET_MICROUSD=3000000` e `CLICKO_DIRECTION_PHASE_CAPS` com `voice=500000`, `cuts=750000`, `sound=750000` e `motion=1000000` em um objeto JSON. O teto soma gastos confirmados e reservas pendentes no mesmo banco.
4. Para disponibilizar os guias instalados fora do repositório, configure `CLICKO_DIRECTION_SKILLS_DIR` com o diretório de competências autorizado. O índice lê a instalação local do projeto por padrão e requer `CLICKO-SOURCE.txt` para cada guia externo. Os cinco cartões do cofre audiovisual acompanham o backend. Os 75 pacotes locais precisam ser provisionados no ambiente que executa a API.
5. O histórico mantém a reserva de uma chamada de resultado desconhecido. Uma recusa explícita de autenticação da Anthropic libera a reserva e informa que a chave precisa ser verificada. Em caso de interrupção, inicie outra revisão a partir da versão salva. Consulte o consumo na Anthropic para reconciliar a tentativa.

### Verificação do estúdio

Use `npm run verify:studios` para rodar as suítes Node e Python e a montagem real no navegador em perfil isolado. O teste abre um registro de formato Craft e compara os downloads de vídeo e de material com os bytes originais. Os testes de contratos isolam o acesso de outro cliente.

O fluxo local foi validado em navegador e API. Fases da Lua também passou pela fila Redis e Celery, com o worker Linux da Clicko e download pela API no laboratório isolado. A instalação no ambiente publicado segue no [[Roadmap]]. Veja o [[Devlog]] e o [guia operacional](https://github.com/vexel-bot/res/blob/main/docs/studios/MONEYPRINTERTURBO.md).

Para voz, narração, decupagem, trilha, ambiência e efeitos, consulte o [cofre audiovisual compartilhado](https://github.com/vexel-bot/res/blob/main/Clicko%20-%20Segundo%20C%C3%A9rebro/00%20In%C3%ADcio.md).

Consulte [[Direção de arte a partir da Sol]] para o fluxo de revisão visual e a leitura dos casos de Hotspot.

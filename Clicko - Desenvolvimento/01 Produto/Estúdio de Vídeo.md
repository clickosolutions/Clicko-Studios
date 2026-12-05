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

Para voz, narração, decupagem, trilha, ambiência e efeitos, consulte o [cofre audiovisual](obsidian://open?vault=Clicko%20-%20Segundo%20C%C3%A9rebro&file=00%20In%C3%ADcio).

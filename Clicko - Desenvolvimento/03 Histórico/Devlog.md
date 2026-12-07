# Devlog

Adicione a entrada mais recente no topo. Quando uma mudança afetar um fluxo, atualize também a nota correspondente e o [[Roadmap]].

## 07/12/2026 · Integração da Dev-Sparda e da direção sonora na main

O pacote de integração preserva os oito commits da Dev-Sparda e acrescenta as ferramentas de som do MCP, incluindo busca de música e efeitos, ficha de som, automação, inspeção, faixas separadas e orçamento compartilhado. No checkout Windows, passaram a checagem TypeScript, os 287 testes do npm, seis testes do MCP e 11 testes selecionados do backend. A integração não gerou novas produções nem fez chamadas pagas.

## 07/12/2026 · Quatro filmes inéditos para comparar áudio

O MCP criou quatro projetos e exportou oito arquivos sobre startups. Cada projeto isolou uma mudança de voz, trilha, efeito ou ambiente. Os 720 quadros de cada versão coincidiram com a imagem-base. Os oito MP4 passaram no perfil social, e nove pares de faixas de controle coincidiram byte a byte. O Chrome verificou reprodução e exportação do formulário de escuta. A seleção editorial segue aberta.

O limite local de cenas precisou passar de dez para 13, incluindo a verificação inicial. A listagem do projeto e o histórico de renderização expõem conjuntos diferentes de materiais. Ao salvar a ficha de som, foi preciso usar o ID da cena devolvido pelo render para o backend recuperar seu checksum. A mesma compressão de voz corrigiu o nível de entrega nos dois lados dos pares afetados.

## 05/12/2026 · Dicção PT-BR na mixagem de Meu ISP

O Codex comparou a mesma frase de Meu ISP com a tomada existente, Kokoro, MagpieTTS v2607 e Chatterbox PT-BR. A Clicko montou Magpie pelo MCP com as quatro camadas de fundo da revisão B e preservou a janela de 74 quadros. O transcritor local recuperou “hotspot” na faixa isolada e na mixagem. A grafia fonética falhou no Kokoro, enquanto a grafia original funcionou. Os dois modelos externos foram testados nas demos com texto lexical e sem arquivos do projeto. Não houve gasto de API. A preferência de escuta continua em aberto.

## 05/12/2026 · Trilha licenciável e composição pelo MCP

O MCP passou a buscar trilhas profissionais no Jamendo, registrar o arquivo licenciado por produção e cotar ou compor música instrumental pelo ElevenLabs. O áudio enviado como licenciável conserva permissão pendente até o registro do comprovante. A reserva da composição usa o teto compartilhado com os efeitos e a direção. Os 13 testes do backend e seis do MCP passaram. As respostas externas foram simuladas e o custo de API foi US$ 0. [Plano de direção sonora](../../docs/plans/2026-12-05-clicko-direcao-sonora-cinematografica.md).

A página de escuta passou a equilibrar o volume separadamente no filme inteiro e na passagem crítica. O Chrome reproduziu o MP4 de Startups, passou ao trecho de 15,5–19 s e exportou uma resposta de teste com a preferência associada ao dispositivo. O caminho local de direção e mixagem do MCP usa as ferramentas da Clicko e os arquivos entregues pelo diretor. Qwen-Image-Edit pertence ao fluxo de aparência de UGC. Kokoro e Chatterbox PT-BR já constam do código de voz. MagpieTTS da NVIDIA e Magenta do Google entram como candidatos de pesquisa.

## 05/12/2026 · Acabamento da entrega sonora

O motor recebeu redução de ruído com compensação do atraso, controle de sibilância, faixas de grupo em FLAC e verificação das fontes na montagem comercial. A cotação e a síntese de efeitos pelo ElevenLabs usam o teto compartilhado. O ensaio de fornecedor simulou liberação do arquivo, nova tentativa, resposta perdida e saldo insuficiente. Não houve chamada paga.

As quatro faixas revisadas de Meu ISP B foram regeneradas a partir do plano usado pelo MCP. O master coincidiu byte a byte com o WAV da revisão. Em Volta, a confirmação conservou o mesmo deslocamento no MP4 e na faixa separada. Em Startups, o início previsto apareceu na análise, com correspondência fraca na mixagem completa.

## 05/12/2026 · Inspeção de áudio, reserva compartilhada e escuta comparativa

O MCP extrai trechos com a versão da fonte e medidas sonoras. No perfil DEV, Volta e Startups renderizaram trechos de 4,4 s e 3,5 s. O orçamento considera outros trabalhos com reserva financeira vinculados ao projeto. Dois pedidos de US$ 1,50 simulados sob um teto de US$ 2 confirmaram a recusa da segunda reserva. Um sinal controlado passou na tolerância de um quadro após a exportação para MP4. O Chrome registrou e exportou uma resposta de teste do formulário comparativo. A rodada não usou API paga.

## 05/12/2026 · Ficha de som ligada ao mixer

O MCP salva o rascunho da montagem e renderiza o plano de som de uma ficha como prévia ou mixagem. O efeito ancorado a um gesto na fonte acompanha sua posição e indica quando o ponto foi retirado ou aparece mais de uma vez. O histórico guarda o plano usado e pode restaurá-lo. Em Volta e Startups, os efeitos foram movidos em 60 quadros pelo rascunho e medidos nas prévias WAV em perfil DEV. A diferença para a marca foi de três amostras em Volta e zero em Startups. A rodada de API custou US$ 0.

## 05/12/2026 · Direção sonora e remasterização pelo MCP

A branch Dev-Sparda recebeu localmente o repertório de 24 fichas, a busca de áudio, o plano sonoro por cena, a mixagem com automação, faixas separadas, a remasterização sem reencodar a imagem e o teto de gastos por projeto. O teste de concorrência verificou uma tentativa do Claude enquanto uma chamada externa simulada aguardava resposta com saldo reservado.

No perfil DEV, o Codex dirigiu e exportou oito versões pelo MCP do Estúdio de Vídeo. O ensaio verificou quatro originais, hashes dos quadros e tempos, volume para redes sociais e audição em mono por medição. A página comparativa foi verificada em Chrome. O custo de API registrado foi US$ 0. Os fornecedores comerciais e a preferência em escuta cega ainda pedem homologação. [Plano em Markdown](../../docs/plans/2026-12-05-clicko-direcao-sonora-cinematografica.md).

## 05/12/2026 · Versão v0.21.0 na branch Dev-Sparda

Mudança: as correções da auditoria e o servidor MCP foram commitados em `Dev-Sparda` em Conventional Commits, e `scripts/devlog.mjs` registrou os commits e calculou a versão (três `fix` levaram a v0.20.3; o `feat(mcp)` levou a v0.21.0; `build`, `ci` e `docs` não mudam a versão). Também foi produzida pelo MCP uma apresentação em motion de 60 s da plataforma (1920×1080, sem API paga); o vídeo e os scripts ficam fora do repositório. Verificação antes do push: `npm test` com 283 de 284 (a falha restante já existia: `governanceDataAccess`), `npm run lint` sem erros, `scripts/devlog.test.mjs` e `scripts/private-files.test.mjs` sem falhas, `mcp-server/test_clicko_studios_mcp.py` com 5 testes. Pendentes: item 9 (governança em PostgreSQL), item 17 (limpeza do histórico) e validação do Docker e do CI no GitHub. Quando a branch entrar na `main` por merge, o workflow reconhece os commits já registrados; um squash criaria commits novos e contaria a versão de novo.

## 05/12/2026 · Servidor MCP do Estúdio de Vídeo

Mudança: novo servidor MCP `clicko-studios` em `mcp-server/clicko_studios_mcp.py`, com launcher `scripts/mcp-studios.mjs`, `.mcp.json` e `npm run mcp:studios`. O Claude Code ou o Claude Desktop cria projetos, envia materiais, vê quadros, analisa, executa a direção e monta o MP4 pela API local dos Studios. Motivo: editar sem `ANTHROPIC_API_KEY`; o cliente faz a direção dentro da assinatura. Verificação: cliente MCP real por stdio contra o `dev:local` entregou um MP4 1080×1920 de 3,0 s com trilha, legenda e transição; prévia de emenda bem-sucedida; operação `claude` recusada; `mcp-server/test_clicko_studios_mcp.py` com 5 testes; o CI roda esses testes no job `python`. Detalhes em [[Estúdio de Vídeo]]. Commit: `77b7363` (`feat(mcp)`), na branch `Dev-Sparda`. Versão: v0.21.0.

## 05/12/2026 · Correções restantes da auditoria (itens 3 e 5 a 17)

Mudança, por item do [[Checklist de correções da auditoria]]:

- 3: a cena programática exige Owner ou Admin, tem limite por hora por ambiente (`CLICKO_DIRECTION_SCENE_HOURLY_LIMIT`) e aceita runtime isolado (`CLICKO_DIRECTION_CONTAINER_RUNTIME`, por exemplo `runsc`).
- 5: eventos do Stripe mais antigos que o último aplicado são reconhecidos sem alterar o estado.
- 6: limites de tentativa no cadastro e no login (IP com e-mail, e-mail, IP), scrypt também para e-mail inexistente, mapa de tentativas limitado e regra de senha no convite.
- 7: Radar e `/api/ai/*` usam o ambiente da sessão; um `workspaceId` divergente no corpo recebe 403.
- 8: campos do usuário entram nos prompts como literais JSON e o contexto do ambiente vai delimitado, com aviso de que são dados.
- 9 (parcial): compactação da governança antes de cada mutação. A migração para PostgreSQL continua pendente.
- 10: o snapshot de rollback é refeito depois das chamadas ao Stripe e do processamento do avatar.
- 13: sem mudança de comportamento; o orçamento do Claude da direção é avaliação de um único ambiente.
- 14 a 16: 404 JSON para `/api/*` inexistente, `/api/capabilities` com sessão, `/api/ready` sem driver de armazenamento, rotas legadas no cliente da KLIC e sem o selo de compatibilidade calculado por heurística.
- 11, 12 e 17: ver a seção de CI, deploy e higiene abaixo.

Motivo: fechar os achados da auditoria da v0.20.0. Verificação: `npm test` com 283 de 284 (a falha restante já existia: `governanceDataAccess`); `npm run lint` sem erros; `scripts/devlog.test.mjs` e `scripts/private-files.test.mjs` sem falhas; os dois testes novos de `backend/tests/test_video_direction.py` passaram com Python 3.11 no Windows. Servidor local em modo de desenvolvimento: `/api/nao-existe` 404 JSON, `/api/capabilities` 401 sem sessão. Commits: `07cfc52` (governança), `6c4b03b` (API), `61cef70` (vídeo), `86fe379` (Docker) e `4178666` (CI), na branch `Dev-Sparda`. Versões: v0.20.1 a v0.20.3.

## 05/12/2026 · Créditos KLIC nas ferramentas legadas de IA

Mudança: as oito rotas generativas de `/api/ai/*` passaram a debitar 1 `klic_credits` do plano antes de chamar o provedor, pelo helper `server/klic/legacyCredits.ts`. Motivo: só a conversa KLIC descontava créditos, e as ferramentas de campanha, copy, calendário, métricas, matriz e briefing contornavam a quota do plano. Verificação: `server/klic/legacyCredits.test.ts` confere o débito, a recusa sem sessão e a recusa com saldo esgotado sem chamada ao provedor. `npm test` passou em 278 de 279 testes; a falha restante já existia (`governanceDataAccess`). `npm run lint` sem erros. Commit: `6c4b03b`, na branch `Dev-Sparda`. O item 3 do [[Checklist de correções da auditoria]] aguarda decisão de produto. Próximo passo: item 5, ordem dos eventos do Stripe.

## 05/12/2026 · Caminhos com segmentos de ponto no proxy dos Studios

Mudança: o proxy dos Studios recusa com 400 (`STUDIOS_PATH_INVALID`) caminhos com segmento `.` ou `..`, inclusive codificados ou com barra invertida, e confere o caminho já resolvido antes de repassar. Motivo: a verificação usava o caminho bruto e o repasse usava `new URL`, que resolve esses segmentos; `/api/v1/assets/../product-evolution` chegava a rotas fora dos Studios com o JWT da ponte, e um `POST` com `%2e%2e` escapava da regra de cobrança de `editing-ai-jobs`. Verificação: `server/studios/proxy.test.ts` envia os caminhos crus; o teste falhou antes da correção (200 em vez de 400) e passa depois. `npm test` passou em 277 de 278 testes; a falha restante já existia (`governanceDataAccess`). `npm run lint` sem erros. Commit: `6c4b03b`, na branch `Dev-Sparda`. Próximo passo: item 3 do [[Checklist de correções da auditoria]], programa de cena enviado pelo cliente.

## 05/12/2026 · Registro de ambiente com IDs do servidor

Mudança: `POST /api/governance/workspaces/register` passou a gerar os IDs do ambiente e do administrador, ignorar os IDs enviados pelo navegador e exigir a mesma origem. As identidades de demonstração `ws-1` e `ws-personal` só carregam com `NODE_ENV` igual a `development` ou `test`. Motivo: com IDs existentes, a rota vinculava a credencial do chamador ao administrador daquele ambiente; com o seed ativo em produção, qualquer conta nova administrava um plano pago. Verificação: `server/auth.test.ts` cobre o registro com `ws-1`/`usr-master` e a troca recusada; `server/governanceSeed.test.ts` sobe a governança em processos separados por ambiente. `npm test` passou em 276 de 277 testes; a falha restante já existia (`governanceDataAccess`, 404 em vez de 403 no Windows com Node 26). `npm run lint` sem erros. Commit: `07cfc52`, na branch `Dev-Sparda`. Próximo passo: item 2 do [[Checklist de correções da auditoria]], path traversal no proxy dos Studios.
## 05/12/2026 · Primeiras fichas de direção sonora

O catálogo incorpora oito fichas para consulta pelo Claude. As fichas descrevem o trecho, a evidência, uma escolha prática e como avaliar o resultado. O cofre audiovisual guarda a cobertura da pesquisa de base e os trechos seguintes. Os 13 testes de direção passaram no ambiente local. O ensaio com resposta simulada verificou a abertura da ficha e o registro de sua origem e hash no histórico. [Plano aprovado](https://chatgpt.com/space/page_a226bf27df688191b0ec2be786930f09).

## 05/12/2026 · Encerramento da coleta e decisões de edição

A rodada encerrou com dois formulários. A revisão dos quadros dos MP4 existentes conferiu a prévia e a confirmação em Volta e a saída do gráfico e a volta dos cartões na releitura de Startups. As decisões registram as janelas e o que precisa ficar demonstrável em cada cena. A contagem de primeira exibição segue separada dos relatos de quem conhecia os cortes. A comparação de compreensão entre versões permanece inconclusiva. Custo de API de US$ 0. Veja [[Roadmap]].

## 05/12/2026 · Segunda resposta da coleta

A consolidação local registrou duas sessões. A sessão 02 declarou familiaridade com os dois cortes e entrou como retorno qualitativo. Volta continuou difícil de entender. Na releitura de Startups, a pessoa reconheceu o ciclo e apontou velocidade e conhecimento do tema como fatores da compreensão. A contagem de primeira exibição segue em um para Startups inicial, zero para a releitura e um para Volta. O ensaio de consolidação usou os dois formulários exportados. Veja [[Roadmap]].

## 05/12/2026 · Primeira resposta e revisão do questionário

A primeira sessão cobriu Startups inicial e Volta. Em Startups, a compreensão declarada ficou sem evidência na resposta e a pergunta de detalhe foi interpretada como uma comparação entre vídeos. Em Volta, a pessoa relatou confusão. O questionário 2 explicita que a pergunta de detalhe se refere ao vídeo recém-exibido. O relato espontâneo permanece igual e a consolidação identifica as versões do questionário. A amostra ainda não permite comparar os cortes de Startups.

## 05/12/2026 · Consolidação da primeira exibição

O ensaio aceita as exportações locais e produz o relato espontâneo para leitura cega, o mapa da equipe e as contagens por corte, familiaridade e ordem. Dados sintéticos verificaram exclusão de ensaios técnicos, deduplicação, preservação do relato e recusa de versões conflitantes. A pasta de coleta ainda está vazia. Veja [[Estúdio de Vídeo]].

## 05/12/2026 · Coleta de primeira exibição

O ensaio alterna uma versão de Startups e o Volta em quatro ordens. A página local exibe os MP4 completos e coleta o relato espontâneo antes de perguntar pela evidência. O Chrome conferiu as quatro ordens e a exportação em JSON. As respostas usadas no teste técnico são identificadas à parte. A leitura do público aguarda a coleta humana. Gasto de API de US$ 0. Veja [[Estúdio de Vídeo]].

## 05/12/2026 · Decupagem no backend e avaliação da busca

A consulta dos planos saiu do Estúdio. A direção tem acesso aos planos e posições pelo backend e pela ferramenta `ler_decupagem`. A busca no acervo reconhece plurais regulares. Na amostra de dez consultas com os originais de Sol, Startups e Volta, 8 de 8 consultas com trecho útil o recuperaram no primeiro resultado, ante 5 de 8. A busca por assinatura retornou um documento sem a ação pedida. Gasto de API de US$ 0. Veja [[Estúdio de Vídeo]].

## 05/12/2026 · Decupagem para consulta e entrada de originais externos

A edição dos planos passou para uma rota própria da direção. No Chrome, a ficha de Startups mostrou a sequência, e salvar a ficha pela interface preservou os planos. Em Volta, um WebM real do Wikimedia Commons foi vinculado com autoria, licença, condição de uso e checksum. A repetição reutilizou o arquivo. O rascunho aceitou a fonte autorizada e recusou a condição **Somente referência**. O ensaio custou US$ 0 de API. Veja [[Estúdio de Vídeo]].

## 05/12/2026 · Decupagem com vários planos por ficha

As alternativas alimentam uma sequência editorial ordenada com versão, recorte, função, estado visível e janela de leitura. No Chrome, três planos com material dos dois cortes de Startups foram reordenados e projetados em um rascunho com sobreposição. Três planos de Volta reabriram na minutagem do MP4. A prévia abriu diretamente no trecho. O ensaio usou US$ 0 de API. Veja [[Estúdio de Vídeo]].

## 05/12/2026 · Comparação de materiais na ficha de cena

A ficha guarda âncora visual, alternativas por versão do arquivo, intervalos, função, prova observada e lacuna de cada trecho. No Chrome, os dois cortes de Startups e dois intervalos de Volta reabriram lado a lado. Trocar o trecho escolhido de Startups mostrou o aviso de mudança e conservou o parecer anterior. A comparação usou os originais e custou US$ 0 de API. Veja [[Estúdio de Vídeo]].

## 05/12/2026 · Momentos da cena na Revisão de sequência

O Estúdio passou a guardar pista, prova, virada e retorno no histórico da versão da ficha. Os atalhos apontam para o instante do original e mostram o tempo entre marcas. O Chrome conferiu 12 momentos entre Sol, dois cortes de Startups e Volta, incluindo a virada de 17,50 s na releitura e a volta dos cartões 1 s depois. As marcações e os pareceres reabriram com os MP4 originais. O ensaio usou US$ 0 de API. Veja [[Estúdio de Vídeo]].

## 05/12/2026 · Busca externa por função editorial

O Estúdio consultou o Wikimedia Commons a partir das lacunas dos dois cortes de Startups e do Volta. Os resultados escolhidos voltaram com página de origem, autoria, licença declarada e permissão a confirmar depois de reabrir as fichas. A validação no Chrome manteve os MP4 originais na Revisão de sequência e os links como material de consulta. Gasto de API de US$ 0. Veja [[Estúdio de Vídeo]].

## 05/12/2026 · Referências externas por ficha

A busca sem resultado leva ao cadastro manual de referência na ficha. O diretor salva a URL, a condição de uso e a nota de permissão quando cabível. Os dois cortes de Startups e o Volta reabriram no Chrome com suas referências e os MP4 originais. A edição de uma nota ficou restrita à ficha correspondente. O ensaio usou URLs de teste, sem acessar páginas externas ou rodar montagem. Custo de API de US$ 0. Veja [[Estúdio de Vídeo]].

## 05/12/2026 · Observações da revisão por versão do material

A ficha guarda parecer, comentário e textos em cena com a versão do arquivo e o intervalo usado na revisão. No Chrome, os dois cortes de Startups e o Volta recuperaram as observações depois de reabrir o projeto. Ao substituir a releitura pelo corte inicial nos mesmos 13–23 s, o Estúdio avisou sobre a mudança, manteve a observação anterior no histórico e abriu a nova revisão com os campos vazios. As duas observações permaneceram acessíveis após salvar. Gasto de API de US$ 0. Veja [[Estúdio de Vídeo]].

## 05/12/2026 · Roteiro e posições da ficha na montagem

A ficha guarda o ID, a versão e o texto do trecho de roteiro vinculado. Alterar o trecho sinaliza uma versão nova sem substituir a leitura anterior da ficha. O Estúdio localizou os dois cortes de Startups e o Volta pelos tempos de seus MP4 e conferiu a projeção de um rascunho de montagem com recorte, fusão e reordenação. O rascunho reabriu no projeto. Gasto de API de US$ 0. Veja [[Estúdio de Vídeo]].

## 05/12/2026 · Busca por função editorial na ficha

A busca filtra vídeos por função e pontua palavras de fichas salvas e metadados do acervo. O Estúdio mostra o motivo do resultado, abre o original e leva o intervalo anotado à ficha. No Chrome, cada uma das três consultas trouxe o trecho esperado no primeiro resultado. A seleção abriu a Revisão de sequência nos MP4 originais. O ensaio também confirmou a busca sem correspondência e o registro da lacuna. A API preserva o escopo do workspace e exige base de uso para vincular vídeo de outro projeto. Gasto de API de US$ 0. Veja [[Estúdio de Vídeo]].

## 05/12/2026 · Fichas de cena ligadas à revisão

O Estúdio salva a descoberta, a prova visual, a decisão e o intervalo de um material já existente. A ficha reabre no projeto e leva à Revisão de sequência com o checksum original. No Chrome, o ensaio reabriu as fichas dos dois cortes de Startups e do Volta e confirmou os três intervalos. Os testes da API verificam reabertura, conflito de revisão, intervalo inválido, material de outro projeto e mudança de checksum. Gasto de API de US$ 0. Veja [[Estúdio de Vídeo]].

## 05/12/2026 · Revisão de sequência em vídeo existente

O Estúdio abre uma janela de até 30 s do original. O controle de tempo sincroniza o player, as palavras de análises anteriores, o texto anotado e o RMS da mixagem por janela de 250 ms. O teste local no Chrome conferiu o checksum do MP4 de Startups, 40 janelas entre 13 e 23 s, três anotações, limite de reprodução, exportação do JSON e recusa de um intervalo inválido. O ensaio usou o arquivo existente e custou US$ 0. Veja [[Estúdio de Vídeo]].

## 04/12/2026 · Decisões editoriais da Sol

O catálogo de direção oferece oito fichas da Sol por pergunta editorial. Cada ficha inclui tempos, evidência, interpretação, condições de uso e uma pergunta de revisão. O histórico registra a versão do texto consultado. O Codex aplicou as fichas a Startups e Volta usando quadros de arquivos existentes. O ensaio documentado no cofre audiovisual é uma revisão informada. A conferência do catálogo usa uma resposta simulada da API do Claude. Custo de API de US$ 0.

## 04/12/2026 · RIFE no Café Aurora

Em três planos do acervo, a interpolação recuperou o quadro intermediário com menor erro que a fusão simples em servir e coar. Nos grãos, a fusão foi mais próxima da referência. O teste local a 320 px mediu fidelidade de quadro. A fluidez em reprodução segue em aberto. Ver [[Roadmap]].

## 04/12/2026 · Trilha sob a fala com áudio de produção

As duas mixagens locais de um trecho de 10 s do Café Aurora reutilizaram a locução pt-BR e a trilha em faixas separadas. A redução padrão baixou a música em 4,45 e 6,13 dB nas duas frases medidas. O nível voltou ao original nas pausas amostradas. A diferença de loudness entre os WAVs foi de 0,2 LU. Gasto de API de US$ 0. A prova mede o comportamento do motor. A preferência e a compreensão por escuta seguem abertas. Veja [[Estúdio de Vídeo]].

## 04/12/2026 · Cartela de marca e trilha sob a fala

O Estúdio prepara duas mixagens comparáveis com ganhos manuais preservados. Num ensaio de 4 s, a trilha baixou 6,57 dB no intervalo de teste com voz. As medições da voz e da trilha fora desse intervalo permaneceram iguais na precisão de 0,01 dB. O modelo paramétrico de cartela roda em uma imagem Revideo isolada, grava o clipe e os parâmetros no projeto e aparece como ferramenta para o Claude quando o worker está configurado. O teste em navegador exportou cartelas de 60 e 90 quadros pelo acervo e inseriu uma delas numa montagem de 120 quadros. A validação usou FFmpeg, navegador local e contêiner Linux. Gasto de API de US$ 0. A escolha de cartela numa sessão real do Claude segue por validar.

Demucs, RIFE, Real-ESRGAN e BiRefNet geraram artefatos em bancada com amostras controladas. Real-ESRGAN ampliou a imagem com erro maior que o bicúbico na amostra. Os candidatos continuam em avaliação. A geração com Wan 2.2 aguarda hardware compatível. Veja [[Roadmap]].

## 04/12/2026 · Organização do repositório e validação do Estúdio

As rotas de entrada, acervo e recuperação local foram separadas da montagem. A consulta usa as permissões existentes. O [[Estúdio de Vídeo]] indica o fluxo ativo e o [acervo técnico](https://github.com/vexel-bot/res/blob/main/docs/studios/archive/README.md) registra como recuperar os Crafts, o demonstrador independente e os candidatos experimentais. Quatro relatórios internos foram preservados no acervo local por checksum e retirados da árvore atual.

O Estúdio local exportou 60 quadros com fusão e legenda. No acervo, o ensaio abriu um registro de formato Craft e conferiu por SHA-256 os downloads de vídeo e material. O comando `npm run verify:studios` reúne Node, Python, navegador, proteção da distribuição e os cinco testes do Devlog. A execução no navegador usa um plano de teste sem chamadas ao Claude, conforme ajuste de escopo.

A imagem de mídia construída localmente passou de 2.551.366.723 para 2.027.042.293 bytes na comparação com a etapa 4. A linha de base da etapa 2 tinha 1.753.837.761 bytes, antes da inclusão da análise de cenas e fala. A imagem padrão mantém FFmpeg e o ambiente de análise e dispensa REA Video. A imagem web local mediu 724.393.744 bytes e deixou o Vite e o tsx na cadeia de build e desenvolvimento. A verificação das imagens no ambiente publicado continua no [[Roadmap]].

## 04/12/2026 · Acabamento e sequência editável

O plano do Claude aceita legendas na cor da marca, fonte WOFF2 do projeto, normalização por destino, fusão e passagem pelo preto. A checagem do MP4 relata preto, imagem estática, silêncio e nível de áudio. O Claude pode usar a transcrição revisada para preparar legendas, examinar quadros do último exportado e propor mudanças para aplicação no Estúdio.

No Estúdio local, uma montagem sintética de 4,5 s com dois efeitos de transição preservou 135 quadros a 30 fps, renderizou duas legendas com a fonte anexada e detectou os intervalos de preto, imagem estática e silêncio. O MP4 mediu −14,05 LUFS para alvo de −14 LUFS. No ensaio do motor com os três perfis, a maior diferença para o alvo foi de 0,05 LU. O teste de direção usou resposta simulada e confirmou que a decisão volta como proposta. Gasto externo de US$ 0.

A entrega editável inclui OTIO, XML FCP 7, originais e legendas separadas. Os dois formatos foram lidos por software e preservaram a duração, os cortes, as entradas de transição e as referências dos cinco arquivos de imagem e áudio. A importação no Premiere e no DaVinci Resolve e a direção com o Claude real continuam abertas no [[Roadmap]].

## 04/12/2026 · Análise de materiais para a decupagem

O Estúdio analisa o material de origem com PySceneDetect, faster-whisper local e FFmpeg. Registra mudanças de cena, palavras e pausas candidatas. A interface permite consultar e ouvir o intervalo e corrigir uma palavra em nova revisão. O Claude recebe o índice de análises por material e pode ler até 30 segundos por vez. O histórico registra a consulta e o plano continua sob decisão editorial.

O navegador apresentou a análise e a prévia sonora. Em uma amostra limpa de 15 segundos e na variante ruidosa, foram encontrados dois cortes de referência e reconhecidas as 14 palavras. A amostra limpa gerou uma sugestão de pausa. O acesso do Claude à revisão corrigida passou com resposta simulada. Falta ampliar o corpus de avaliação e validar o uso pelo Claude real.

No ensaio isolado com configuração de produção, a fila usou PostgreSQL, Redis, Celery e S3 compatível. A Clicko passou a gerar links de download com SigV4 e nomes compatíveis com caracteres acentuados. A verificação no ambiente publicado permanece no [[Roadmap]].

## 04/12/2026 · Fila de montagem e entrada de materiais

Fases da Lua percorreu a API, Redis e Celery e foi exportado pelo worker Linux atestado em `studio.media.cpu`. A homologação isolada usou banco SQLite e armazenamento local em volume Docker. O p95 observado foi de 0,188 s na primeira rodada e 0,453 s após as mudanças de entrada. Em cada rodada, 20 montagens em andamento foram canceladas e o projeto manteve apenas a entrega anterior.

O Estúdio passou a enviar e vincular cada arquivo em uma operação recuperável. O navegador confirmou MOV e M4A ao redor de um WebM inválido e também importou WebM válido em outro projeto. A prévia e a montagem compartilham a tolerância de 100 ms. O briefing reflete a proporção escolhida. A consulta de entrega usa índice por identificador do trabalho, com suporte a exportações gravadas pelo motor anterior.

No ensaio SQLite com 10 mil ativos, a busca retornou um registro em vez de 10 mil. O p95 caiu de 46,98 ms para 0,016 ms no ensaio SQL local. A admissão consulta os dados dos materiais uma vez e a execução continua verificando seus bytes. A implantação com o banco e o armazenamento de produção segue em aberto.

## 04/12/2026 · Proteção do pacote público e motor de montagem

O relatório interno foi retirado da distribuição e preservado em armazenamento local restrito. O build rejeita documentos de escritório, PDFs e links simbólicos no diretório de arquivos públicos. O worker de mídia deixou de provisionar o ZIP do MoneyPrinterTurbo e o Python associado, que incluía o pacote de legendas khatt.

O Estúdio prepara as cenas e concatena seus fluxos de vídeo com FFmpeg, preservando o contrato de montagem e os IDs dos projetos. O resultado registra o motor e os tempos das etapas. O subprocesso de montagem verifica o cancelamento durante a execução. A recuperação local aceita trabalhar com registros sem um PID válido.

Validação em Windows pelo navegador e pela API, além de montagem no worker Linux isolado. A Clicko exportou Fases da Lua com 450 quadros a 30 fps e manteve a faixa de áudio alinhada. A verificação do pacote publicado, a homologação da fila e o acompanhamento de uma liberação para clientes continuam em aberto. Veja [[Estúdio de Vídeo]] e [[Roadmap]].

Em 20 execuções por motor para o vídeo de 15 segundos, a mediana de render caiu de 18,94 s para 6,97 s e o p95 caiu de 27,30 s para 10,94 s. Incluindo a checagem de quadros, a concatenação caiu de 10,31 s para 0,30 s na mediana. Os 80 MP4 produzidos nos dois cenários decodificaram até o fim. A amostra de Lua preservou o áudio decodificado. O worker Linux local ocupa 1,75 GB diante dos 2,62 GB da imagem anterior. Esses números descrevem o ambiente local.

## 03/12/2026 · Teto para a avaliação A/B com Claude

A Clicko aceita um teto explícito de até US$ 3 nessa avaliação, mantendo o padrão anterior de US$ 2. As chamadas usam a tarifa padrão e o limite contabiliza o consumo e as reservas pendentes. Uma resposta HTTP 401 da Anthropic agora identifica o bloqueio de autenticação e libera a reserva da chamada recusada. O comportamento foi verificado em testes simulados. Veja [[Estúdio de Vídeo]].

## 03/12/2026 · Validação do plano audiovisual

O estúdio agora preserva medições importadas em milissegundos, permite ajustar a janela da emenda e guarda a justificativa de escolha da mixagem. A integração registra saldo e reservas do projeto e consulta um inventário com origem, versão, licença declarada e disponibilidade por competência.

No laboratório, duas versões de Cinema conservaram análises separadas. A prévia de Guarda-chuva incluiu o clique de 6,14 s, alinhado ao áudio exportado. A comparação de Lua manteve os 15 s e o áudio idêntico nos dois cortes. O renderizador recusou pacote fora do catálogo e cancelou uma tentativa preservando o último MP4. Gasto de API de US$ 0. A avaliação editorial por espectadores e a consulta com Claude real permanecem em aberto. Veja [[Plano de evolução audiovisual da Clicko]].

## 03/12/2026 · Direção audiovisual no estúdio

A Clicko registra revisões por projeto. O estúdio mede tempos de fala e leitura, prepara prévias de emenda, compara arquivos e cria mixagens por faixa. O renderizador de cenas usa um contêiner Linux isolado. A integração Anthropic lê o repertório sob demanda e reserva o custo antes de cada chamada.

Verificação em Windows com MoneyPrinterTurbo e Docker Linux. Testados histórico, escopo de projeto, limites com resposta Anthropic simulada, prévia com áudio, mixagem e cenas 2D e 3D. Gasto de API de US$ 0. A avaliação com Claude real depende da configuração da credencial para o espaço de teste. Veja [[Estúdio de Vídeo]].

## 03/12/2026 · Guias de motion para Claude Code

Instalados localmente no Windows 75 guias de 10 coleções. Conferidos nomes distintos, descrições, cabeçalhos YAML e registro de origem. Duas variantes de lower-thirds preservadas. Sem execução de serviços externos, chamadas pagas ou publicação dos pacotes. Uso pelo modelo e resultado audiovisual ainda pendentes. Veja [[Estúdio de Vídeo]].

## 02/12/2026 — README reorganizado e devlog por commit

- **Mudança.** O README da raiz foi refeito: logo, shields, stack, arquitetura, estrutura de pastas, scripts, versionamento SemVer e um bloco de devlog com um dropdown por commit (autor, versão, link e arquivos). O conteúdo antigo foi preservado em `docs/historico/README-anterior.md`, com os links ajustados. O `CHANGELOG.md` ganhou o bloco de versões automático acima do histórico anterior.
- **Como funciona.** O workflow `.github/workflows/devlog.yml` roda `scripts/devlog.mjs` a cada push na `main`, grava `docs/devlog.json`, atualiza `package.json`, README e CHANGELOG e cria a tag `vX.Y.Z`. Até o primeiro push, o bloco mostra um aviso e a versão é `0.0.0`.
- **Verificação local.** `node --test scripts/devlog.test.mjs` passou (5 testes), `devlog.mjs --render` reproduziu os blocos sem alterar o texto e todos os links relativos do README novo e do histórico existem. O workflow não foi executado no GitHub: esta cópia local não é um repositório git, então a geração real por commit ainda precisa ser conferida no primeiro push.

## 28/11/2026 — Estratégia de copy para anúncios em vídeo

- **Mudança.** O [[Estúdio de Vídeo]] usa briefing, campanha vinculada e evidência registrada para preparar o argumento comercial conforme o tipo de oferta e o momento do público. O fluxo sob demanda gera duas aberturas com o mesmo corpo. A revisão salva segue no briefing do Claude com as condições, a prova e o CTA.
- **Verificação local.** No navegador em perfil DEV isolado, o teste conferiu contexto incompleto, validade das fontes, comparação das aberturas com resposta simulada, persistência por projeto e exportação da revisão escolhida. Passaram o TypeScript, os testes do contrato da copy e os cinco testes do serviço versionado. As duas falhas da suíte geral ligadas à navegação dos Crafts também ocorreram na versão anterior.
- **Validação editorial.** A qualidade do texto do provedor e a primeira exibição do vídeo ficam para uma produção autorizada. A validação técnica usou uma oferta fictícia e a saída para o Claude foi conferida no JSON.

## 28/11/2026 — Roteiro e decupagem prática no briefing

- **Mudança.** O [[Estúdio de Vídeo]] inclui orientação de roteiro em cada briefing. Há exemplos e hipóteses de A/B para anúncio de resposta direta, conteúdo explicativo e história de marca. Quatro grupos disponibilizam 20 técnicas de decupagem com exercícios e perguntas de revisão. O Claude escolhe quais aplicar.
- **Verificação local.** O teste de navegador abriu um projeto DEV isolado, baixou o briefing padrão, conferiu as três opções de roteiro, exportou um grupo e o conjunto das 20 técnicas, importou um plano de montagem e confirmou a limpeza das seleções ao reabrir o projeto.
- **Validação editorial.** A primeira exibição deve verificar se o público reconhece o tema, identifica a consequência e entende a prova. A validação da integração verificou o conteúdo que chega ao arquivo de briefing.

## 28/11/2026 — Conhecimento audiovisual no briefing para Claude

- **Mudança.** O [[Estúdio de Vídeo]] exporta os cartões selecionados de voz, narração, decupagem, efeitos, trilha e ambiência. O cofre criativo reúne as análises da Sol e de startups e seis comparações com material existente.
- **Verificação local.** A validação de navegador em um perfil DEV isolado confirmou o download básico, a seleção de dois cartões completos e o retorno a um projeto com seleção vazia. Os exemplos de montagem permanecem compatíveis. O TypeScript passou na verificação.
- **Validação do Claude.** O ensaio de transferência com briefing fictício chegou à tentativa de autenticação da assinatura, que retornou HTTP 401. A próxima validação depende de uma sessão válida. A resposta de uma pessoa à primeira exibição dos A/B também está em aberto.

## 26/11/2026 — Cofre de desenvolvimento

- **Mudança.** Criado o cofre versionado de produto e engenharia. A primeira nota técnica descreve o [[Estúdio de Vídeo]]. O acervo audiovisual segue no cofre local **Clicko - Segundo Cérebro**.
- **Verificação.** Entradas iniciais conferidas contra os caminhos de código, testes e documentação versionados.
- **Próximo passo.** Atualizar o mapa e o estado do roadmap na próxima alteração de produto.

## 25/11/2026 — MoneyPrinterTurbo assume a montagem de vídeo

- **Mudança.** O Claude pode produzir cenas à parte e entregar o plano de montagem à Clicko. O motor monta os clipes e a mixagem. Os projetos anteriores podem ser consultados e baixados.
- **Verificação.** Navegador e API passaram pela montagem e entrega do MP4. O teste verificou corte e áudio. O worker Linux renderizou um MP4. Um projeto antigo real forneceu um vídeo e um material com as rotas Craft desativadas. [Teste de montagem](https://github.com/vexel-bot/res/blob/main/backend/tests/test_moneyprinterturbo_assembly.py)
- **Limpeza local.** Foram removidas 12 imagens dedicadas dos Crafts e do HeyGem. A limpeza reduziu em 22,02 GB o espaço atribuído a imagens pelo Docker antes da instalação do novo worker. O contêiner remanescente dos Crafts foi removido em seguida, com o volume preservado.
- **Código.** [2908fb86b na main](https://github.com/vexel-bot/res/commit/2908fb86b0d51604a181eea3801ea31b74b912e7)
- **Próximo passo.** Instalar o novo worker e verificar a montagem e os downloads no ambiente publicado.

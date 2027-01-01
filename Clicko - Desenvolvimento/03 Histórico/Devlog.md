# Devlog

## Acesso gratuito sem seleção de plano

Cadastro e criação de ambientes passam a oferecer todos os módulos sem nova contratação. A governança Node atualiza os ambientes gratuitos anteriores sem apagar consumo, usuários ou histórico. Mantidos os papéis, o isolamento, os contratos existentes e os controles de provedores. A navegação exibe consumo em vez de upgrade. Testes HTTP locais de governança e cobrança: 14 aprovados. Não houve publicação nem operação financeira.

## Calendário — planejamento, edição e confirmação da fila

Windows local: 58 testes de calendário, publicação, integrações, cobrança, regressão e KLIC passaram; TypeScript, build e verificação de separação pública passaram. PostgreSQL 18 temporário: reservas concorrentes, isolamento, migrações e restauração. Navegador integrado em DEV: Agenda, histórico vazio, título obrigatório, salvar rascunho sem OAuth, recarregar, bloquear agendamento sem conta e editar sem duplicar. Sem envio real. ID estável no formulário para repetir a mesma solicitação, proteção contra respostas atrasadas e prioridade da data confirmada sobre a proposta de aprovação. Rascunho QA mantido apenas no ambiente local.

## KLIC — conversa por voz no piloto

Windows/CPU: Whisper Base e Kokoro ONNX isolados do ambiente dos Studios. Duas saídas WAV distintas, transcrição das duas perguntas, consulta de seguidores de teste e síntese das respostas verificadas via Express. WebM/Opus decodificado e transcrito separadamente. Após tempo excedido em resposta longa, limitadas as threads de síntese e reduzidos os trechos. Escolha na sessão, preservação da preferência por ambiente e correção do início durante a prévia. Sem uso do microfone pessoal, deploy ou validação do provedor de produção.

## KLIC — publicação individual e atenção por cliente

Windows, ambiente isolado: TypeScript e 60 testes passaram. Cobertura de IDs, zeros, contadores omitidos, empates, datas, vínculos, mudança de cliente, alertas e leitura da API com resposta de rede controlada. Chat local com Qwen3 e Express: análise por ID, liderança, estratégia e ausência de vínculos, com recuperação do histórico. A coleta não executa publicação. Sem homologação com redes externas, PostgreSQL hospedado ou carga de produção. Nenhum deploy.

## KLIC — consultas de seguidores e fila

Windows: 55 testes de regressão e consultas passaram. O teste local com Qwen3 e Express verificou histórico, medição ausente, 4.321 seguidores de teste, ausência de envios futuros e limite da comparação entre posts. Aplicados filtros de conta e cliente antes de consultar métricas e agenda. O chat diferencia horário agendado, registro local e publicação efetiva. Sem conexão a provedores sociais ou envio de conteúdo nesta etapa.

## KLIC — navegador e inventário de conexões

Windows, ambiente DEV isolado: FFmpeg do piloto reconhecido, histórico recuperado após recarga e reinício. Uma interrupção na segunda mensagem foi recuperada pelo botão de nova tentativa; causa não isolada. A resposta do modelo repetia um código de campanha ao perguntar por conexões. A mesma pergunta passou a refletir o inventário vazio do cliente ativo. A contagem usa registros autorizados antes da amostragem e distingue contas de redes. Passaram 50 testes de conversas, provedor e integrações. Sem teste em conta social real.

## KLIC — inferência local de texto

Novo perfil opcional para Windows com llama.cpp em loopback, credencial efêmera e uma solicitação por vez. O chat local não recorre ao Gemini. No teste com Qwen3-0.6B Q8_0, duas respostas em fluxo recuperaram o mesmo identificador aleatório via rota Express e foram relidas do disco. Nove testes de provedor e transporte passaram. Não é homologação da interface, voz ou escala.

## Piloto local — KLIC e projetos visuais

Roteamento por modo, referência do documento ativo e link para revisão da tarefa. O editor recupera o projeto sem substituir silenciosamente um briefing alterado. Proposta, aplicação explícita, prévia e exportação PNG usam APIs existentes. Windows: TypeScript e build passaram. Teste de conversa Node com ponte simulada; FastAPI real com SQLite temporário verificou plano por regras, aplicação, PNG, reabertura e isolamento. Das 25 verificações Python, duas dependem de rotas Craft desativadas por padrão; as 25 passaram com STUDIO_LEGACY_CRAFT_ENABLED=true apenas no teste. Sem inferência paga, publicação ou validação de capacidade.

## Calendário e Analytics — pré-verificação do piloto

A checagem sem sessão valida prontidão e proteção das rotas de leitura, sem criar agendamentos nem enviar conteúdo. Passaram 346 testes existentes, dois novos, TypeScript e build. No PostgreSQL descartável, passaram migrações de identidade e dados sociais, isolamento, restauração e execução da fila com mil trabalhos e oito consumidores sem reservas duplicadas. Na prévia pública, saúde e proteção das rotas passaram, mas a prontidão completa retornou 503. Piloto real ainda pendente de ambiente isolado e conta de teste autorizada.

## Threads — preparação local

Prévia e plano gratuito solicitam apenas threads_basic. Rotas de conexão na prévia exigem credenciais próprias do Threads e não liberam publicação. Validação local: 46 testes passaram, TypeScript e build sem erros. Homologação externa pendente.

## LinkedIn — suspensão temporária

Retirado dos canais, sugestões, modelos, pesquisa e configuração. OAuth e operações de integração bloqueados; dados e adaptador preservados. Agendamentos ficam inativos, inclusive os antigos identificados pela conta. Verificação local: 44 testes de integrações, produção e cobrança aprovados, TypeScript e build passaram. Sem teste em PostgreSQL remoto.

## X — preparação para homologação

Prévia e plano gratuito solicitam leitura e renovação via PKCE, sem escrita. Conexão, sincronização e persistência após recarga confirmadas na prévia. Renovação ainda não validada.

## Navegação lateral

Removido o atalho Evolução nas versões aberta e compacta da barra lateral. Mantidos o acesso direto ao histórico e a permissão de Biblioteca para Rostos e vozes.

## Limpeza técnica e isolamento da prévia

- Centralizados cookies, escopo da KLIC, autenticação básica dos adaptadores e chaves de data local. Dashboard filtra a semana antes de ordenar; Analytics agrupa sem copiar listas a cada entrada.
- A prévia não inicia nem reutiliza o agendador. Regressão cobre transição normal → prévia → normal. A versão pública anterior confirmou leitura e sincronização de Facebook, Instagram e TikTok (sandbox); YouTube chegou ao seletor de conta. Nenhuma publicação realizada.
- Windows: duas falhas na execução concorrente inicial (limite de login e persistência); 324 + 5 testes passaram com dois processos e novamente com o novo padrão Windows. TypeScript e build local verificados. Python: compilação de 829 arquivos; Ruff F sem erros na aplicação, scripts, migrações, workers e MCP. Suíte Python não executada; 232 apontamentos nos testes, incluindo imports de fixtures que precisam de revisão com pytest.

## Conexões na prévia

Facebook e Instagram agora têm rotas condicionadas à configuração Meta, incluindo identificação do perfil vinculado. Mesmo em plano pago a prévia solicita conexão, não publicação. Configuração do retorno público e validação de cada conta são etapas independentes.

## TikTok — retorno do perfil

Render confirmou IDENTITY_HANDOFF_COMPLETE na versão 9b5e0f8. O teste com a resposta documentada de /v2/user/info/ reproduziu SOCIAL_PROVIDER_REJECTED. Aceitar error.code igual a ok apenas para HTTP bem-sucedido na API v2 do TikTok. Verificar o vínculo real após autorização no sandbox.

## Troca de instância — prévia

Render salvou as três variáveis do sandbox. Na segunda implantação de c2085fd, a disputa pelo lock revelou SOCIAL_REPOSITORY_NOT_INITIALIZED. O pré-voo agora abre o repositório antes da verificação e o entrega ao roteador só após o lock, sem antecipar o agendador. Consentimento OAuth ainda não validado.

## TikTok — conta de teste

Target Users confirmado no portal. Na prévia, se o servidor anterior ainda detém o lock, a nova instância aguarda por até 180 s antes de iniciar identidade. Apenas o sinal de processo vivo responde durante a troca; o status starting não é homologação. Nenhum dado de sessão ou credencial é registrado.

## TikTok — Login Kit

Confirmados Clicko Solutions, app Clicko Studios e Sandbox Clicko Login com callback da prévia após recarga. Target Users ainda vazio. Local: escopo básico para plano gratuito e prévia, sem rota de publicação na prévia. TypeScript OK. Cinco falhas sem NODE_ENV=test; com ambiente do executor oficial, 32/32 testes de integrações e produção passaram. Não comprova OAuth real. Render e credenciais pendentes.

## Compatibilidade da prévia de planos

O Render rejeitou a troca para 0737716 por IDENTITY_SERVER_ALREADY_RUNNING. Mantida a exclusividade do banco e a instância anterior. Na prévia Vercel, contas sem plano e gratuitas usam o estado da sessão autenticada com o catálogo real. Ativação permanece no servidor. Pré-voo exige catálogo protegido na prévia; status separado no ambiente completo.

## Planos na prévia YouTube

A prévia recusava billing/status (503), invalidando também o catálogo na tela. Permitida a consulta autenticada e incluídos catálogo e status no teste de rotas e no pré-voo Vercel. Nove testes locais de billing e produção passaram. Checkout continua bloqueado.

## YouTube — prévia autenticada

Render a167b50 e Vercel dpl_2XukYJtEU1LvmdnXyPrwpc9KTaMp. Corrigido o hash CSP do bootstrap com CRLF; cadastro exibido no Chrome. Prontidão específica 200, sessão e conexões sem login 401, retorno sem estado 400. Falta autorizar e verificar o canal real.

## YouTube — implantação isolada

Branch homologacao/youtube-leitura publicada no repositório oficial. Build do Render 4a5aafb compilou, mas a inicialização recusou iniciar sem STUDIOS_BRIDGE_KEY_REQUIRED. O deploy por SHA desativa o auto-deploy. A prévia específica restringe as rotas ao fluxo de identidade, plano gratuito e conexões, sem criar uma chave fictícia ou aprovar a prontidão geral. Não usar a publicação estática da CI para substituir a prévia autenticada.

## YouTube — escopo de leitura confirmado

Após recarregar Acesso a dados no Google Cloud, youtube.readonly aparece na lista salva. Render aponta para clickosolutions/Clicko-Studios main (7f73059), com o primeiro deploy cancelado. A versão remota não inclui a rota de adesão gratuita do teste local. A consulta ao health do Render expirou; na Vercel, /api/health e /api/integrations/oauth/callback retornaram 404. Nenhum canal autorizado nesta validação.

## YouTube — credenciais de homologação

Confirmado um testador no Google. Conferidos projeto, ID do cliente web, final do segredo ativo e retorno público no console. GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e SOCIAL_TOKEN_ENCRYPTION_KEY adicionados ao serviço Clicko-Studios no Render com Save only. Nomes das variáveis confirmados após recarregar. Sem deploy, autorização de canal ou teste real de tokens. Escopo youtube.readonly localizado, ainda não confirmado no Google.

## YouTube — validação anterior à implantação

Render vinculado a clickosolutions/Clicko-Studios main (7f73059). Primeiro deploy cancelado na compilação; variáveis dos bancos salvas depois com Save only. Console Google: retorno da Vercel confirmado no cliente ativo, YouTube Data API v3 habilitada, zero usuários de teste e zero escopos cadastrados. Na prévia, health e callback HTTP 404. A preparação autenticada exige ready com Studios disponível. Não substituir o retorno pelo endereço raiz do JSON antigo.

Local: a validação de produção agora rejeita provedor configurado sem chave de criptografia. Com NODE_ENV=test, 33 testes passaram (integrações, produção, billing e origens). Google simulado nesses testes; canal real e acesso aos bancos via Render não homologados.

## Neon — acessos de execução

Criados clicko_auth_runtime e clicko_social_runtime sem senha. Em cada banco, leitura de 10 tabelas e escrita em 9, com migrações somente para leitura. Consultas de privilégios em public: zero tabelas com acesso cruzado nos dois sentidos. Isso não comprova bloqueio de CONNECT nem login real. Render não alterado nesta etapa.

## YouTube — inicialização dos bancos Neon e conferência do retorno

No console do Neon, dois bancos exclusivos no mesmo projeto, sem alteração em neondb. Aplicação via editor SQL dos esquemas do repositório com proteção por nome do banco, schema public vazio e trava transacional. Consultas finais: clicko_auth com 10 tabelas, revisão inicial 1, estado sem usuários; clicko_social com 10 tabelas e 5 migrações. Não repetir a inicialização. Não testado com logins da aplicação.

Render: formulário Docker Free, repositório oficial e main, seis variáveis públicas; sem serviço criado ou segredos neste passo. Google Auth Platform confirmou a URI pública completa; app externo em teste, zero usuários de teste e listas de escopos vazias. Revalidação HTTP sem sessão: Conexões 200, health, ready, callback e connections 404, connect-src 'none'. A prévia estática ainda não serve a API. Não houve autorização de canal.

## YouTube — destino público confirmado, sem homologação

Destino escolhido: a URL pública da Clicko na Vercel, não localhost. Console Google: apenas a raiz pública cadastrada. GET sem sessão em / e /connected-accounts: 200 HTML; /api/health, /api/ready, /api/governance/auth/session, /api/integrations/connections e /api/integrations/oauth/callback: 404 NOT_FOUND. A resposta de Conexões trouxe connect-src 'none' e form-action 'none', coerentes com scripts/stage-clicko-preview.mjs. O Express espera o caminho de callback completo e responde 400 sem state. Dois testes de scripts/public-origins.test.mjs aprovados localmente. Sem deploy, gravação de credenciais no servidor ou acesso a canais.

## YouTube — cliente Web criado, retorno local pendente

Google Auth Platform confirmou a criação do cliente. Windows: o JSON do projeto contém ID e segredo, mas a única URI é a raiz da prévia, sem o caminho do callback. O mesmo foi confirmado na tela de edição. A URI local esperada pelo backend não consta no cliente. Sem credenciais no Git e sem autorização real de canal até esta verificação.

## YouTube — ativação da API no projeto oficial

No Chrome, a conta oficial não apresentava projeto disponível no seletor. Projeto Clicko Studios criado; console de APIs e serviços confirmou youtube.googleapis.com com status Ativado. Configuração de marca iniciada, ainda sem envio. Windows: rota local de Conexões HTTP 200 e URI de retorno local correspondente ao callback do servidor. Ainda faltam ID e segredo do cliente OAuth web e autorização real de um canal. Sem ativação de cobrança ou publicação.

## YouTube — preparação para conexão real

Selecionar conta Google ao autorizar, informar ausência de canal e não converter flags ou contagens ausentes em métricas. Windows: 27/27 testes de integrações, transporte e operações sociais com provedores controlados; fluxo YouTube de autorização, sincronização com renovação e desconexão; interface isolada, TypeScript e builds Vite/Node aprovados. A conta oficial no Google Cloud apresentou o aceite inicial. O servidor tem callback local, mas não o par de credenciais. Não houve conexão real do YouTube nem publicação.

## Meta — recuperação por Página específica

Após novos retornos reais META_NO_PAGE_TARGET em ambas as redes, confirmados no Chrome a Página gerenciada e os três controles de permissão ativos. Adicionada recuperação opcional por ID sem substituir a busca automática. Verificado em Windows: 24/24 testes com respostas controladas, interface isolada para as duas redes, TypeScript e builds Vite/Node. Modal exibido no Chrome; autorização real pelo titular e confirmação do vínculo ainda pendentes.

## Meta — reconexão com listagem incompleta

META_NO_PAGE_TARGET voltou a ocorrer nos dois fluxos de autorização após a desconexão local. Aplicativo ativo em Integrações comerciais no Chrome; seleção de ativos não verificada. Incluída consulta mínima e resolução individual de Páginas indicadas pela Meta, com mensagens específicas e link para revisar permissões. Windows: 23/23 testes de integrações e planos com respostas controladas, interface isolada, TypeScript, Vite, bundle Node e HTTP 200 local. Nenhum perfil conectado ou pendente no último controle. A validação real requer autorização do titular e nova leitura do perfil; não há credenciais de Instagram Login direto neste ambiente.

## Instagram — recuperação sem nenhuma conexão salva

Reprodução local de META_NO_PAGE_TARGET após remoção dos dois vínculos. Implementada busca de perfis profissionais autorizados por ID do Instagram, além da recuperação via seletor de Página, com confirmação do @ e sem criação de vínculo Facebook. Windows: 22 testes de integrações e planos, TypeScript, builds e interface isolada aprovados. A última tentativa real não deixou perfis pendentes. Aguardando novo consentimento na Meta e confirmação pelo usuário. O navegador autenticado não estava acessível à automação.

## Conexões — apresentação alinhada ao Dashboard

Painel integrado, indicação de estado vazio, atalhos neutros, botões com retorno elástico e preferência por movimento reduzido. Sem alteração na autorização ou nos vínculos. No Windows: TypeScript, build Vite e teste isolado da interface com oito redes, estado vazio, seletor, Escape, sincronização, reconexão e desconexão. Rota local HTTP 200. Sem acesso à aba autenticada para revisão visual dos temas e tamanhos reais.

## Conexões — reconexão do Instagram sem repetir a seleção de Página

Dois retornos META_NO_PAGE_TARGET após a desconexão. A consulta real à Meta confirmou que a autorização de Página ainda permitia identificar e ler o perfil profissional. Adicionados reconhecimento e confirmação explícita do @, proteção contra duplicatas e um adaptador independente de Instagram Login quando configurado. Windows: 20 testes de integrações e planos, interface isolada com cancelamento e confirmação, TypeScript e builds locais. O teste de OAuth direto usou respostas controladas. Faltam confirmação na sessão real da Clicko, credenciais próprias do Instagram Login e validação em PostgreSQL.

## Conexões — sincronização e desconexão por conta

Removidos Testar e Detalhes da linha de conta; a associação de cliente continua disponível no Corporativo. Sincronização com nova tentativa após renovação quando suportada e distinção entre falha transitória e autorização inválida. Desconexão confirmada por ID no ambiente autorizado, sem revogar permissões compartilhadas da Meta. Validação: 18 testes locais de integrações e planos, builds de frontend e servidor, teste isolado de interface das oito redes e leitura real dos perfis Facebook e Instagram. A desconexão foi exercitada com dados de teste, sem remover vínculos reais.

## Conexões — retorno real confirmado e login simplificado

Após os consentimentos, o servidor local registrou sucesso para Facebook e Instagram no Gratuito. Conferidos os dois vínculos após recarregar a página. O seletor mostra contas já conectadas, atalhos para redes disponíveis e o destino do login. Proteção contra autorizações simultâneas e recuperação ao voltar pelo navegador. Validação no Windows: TypeScript e 17 testes locais aprovados; abertura, expansão das demais redes, Escape e larguras efetivas de 373, 500 e 1700 px verificadas. Não houve nova autorização, publicação nem troca do método de login nesta revisão. O login unificado exige portfólio empresarial no painel Meta.

## Meta — Página ausente após consentimento

Dois retornos reais sem conta compatível no Facebook Gratuito. Implementada descoberta complementar restrita aos IDs do consentimento. A tela oferece conexão direta, exibe nomes já vinculados no seletor e não cria registros provisórios nem desmarca outra conta em caso de erro. Windows: TypeScript sem erros; 17 testes de billing e integrações passaram, com respostas controladas para os novos cenários. Pendente comprovar o vínculo após nova autorização real.

## Meta — configuração por rede e tratamento do retorno

O primeiro retorno do Facebook registrou permissão insuficiente e nenhum vínculo. Configurados dois modelos de login com token de usuário para o Gratuito. O retorno diferencia ausência de conta elegível de permissão insuficiente e preserva o aviso durante a remontagem da tela. TypeScript e 15 testes locais de integrações e billing aprovados. A criação dos modelos não comprova um vínculo real nem aprovação pública.

## Meta — permissões mínimas na conexão gratuita

O Gratuito não solicita mais gestão de posts, comentários ou insights do Instagram. Verificação no Windows: TypeScript e 14 testes de billing/integrações passaram, incluindo escopos de Gratuito e Solo e tentativa de sobrescrever o plano no corpo da requisição. No painel da Meta, os oito escopos distintos dos dois conectores constam como prontos para teste; não confundir com autorização do usuário ou aprovação para produção.

## Planos — entrada gratuita

Tela responsiva com ativação sem cartão separada dos quatro planos comerciais. Validação local (Windows): TypeScript, build e 14 testes de billing/integrações passaram. No navegador, ativação, persistência ao navegar, bloqueio da rota de Imagem e retorno a Conexões verificados. Facebook e Instagram oferecem autorização; sem concluir consentimento externo ou cobrança.

## Conexões e isolamento de anexos

Contas Conectadas: restringimos os resultados por cliente/conta, validamos o retorno contra a origem configurada e consultamos a identidade autorizada antes de registrar uma sincronização de perfil. O teste individual não valida as demais contas. TikTok solicita username somente com user.info.profile. Testes de contrato não comprovam consentimento real.

Windows: a regressão compilada da KLIC encerrava o processo com 0xC0000005 durante a leitura de PDF inválido em duas de três rodadas. O parser passou a executar em processo filho com ambiente mínimo, preservando prazo, limite de heap e cancelamento. Após a mudança: três rodadas de nove testes aprovadas e seis lotes mistos aprovados (fonte e build). PostgreSQL 18 temporário: persistência social e recuperação verificadas sem utilizar contas reais.

## Prévia da Clicko na equipe VEXEL

Somente o repositório oficial, sem integração Git nativa. CI publica após os gates Node e Python obrigatórios, apenas push ou disparo manual na main; PRs não recebem o segredo. Criar token Vercel limitado ao projeto clicko-studios-previa, salvar como CLICKO_PREVIEW_TOKEN em Settings → Secrets and variables → Actions e executar CI na main. Não cadastrar credenciais de usuário ou de outras equipes. O deploy via CLI foi testado manualmente e o verificador conferiu 29 rotas HTML e bundle JS. A execução pelo runner não foi comprovada. Para recuperação, restaurar a implantação anterior em Deployments. Não conecta o backend.

## Retirada da origem pública anterior

Endereço desativado removido dos padrões de homologação e dos exemplos. Exigir PUBLIC_APP_URL explícita antes de verificar o frontend e os callbacks. Vincular o novo projeto diretamente à main oficial, sem cópia.

## Repositório exclusivo

Por decisão do proprietário, somente clickosolutions/Clicko-Studios pode servir de origem e destino Git e fonte de implantação. A vinculação da Vercel ao repositório oficial ainda precisa ser confirmada.

## 26/12/2026 — [[Estabilização 04]]

Reintegração seletiva da Biblioteca, testes da ponte privada, recuperação PostgreSQL de identidade, limites de voz e anexos, agendamentos e contratos sociais. Sem publicação, DNS, cobrança ou alteração dos editores.

## 25/12/2026 · Estabilização local 03

Na branch integracao/homologacao-02, sobre 1abd100: identidade PostgreSQL, preferências revisionadas, fila de e-mail, migração do Radar e atualizações pontuais de dependências. Evidências e limitações em [[Homologação pública 03]]. Sem publicação.

## 25/12/2026 · Preparação da homologação 02

Base oficial 4916a08. Integração seletiva, sem publicação. Ver [[Homologação pública 02]] para os contratos divergentes, testes Chrome, PostgreSQL 18, build, TypeScript e pendências.

Adicione a entrada mais recente no topo. Quando uma mudança afetar um fluxo, atualize também a nota correspondente e o [[Roadmap]].

## 12/12/2026 · Acesso compartilhado aos cofres

- **Mudança.** O cofre audiovisual **Clicko - Segundo Cérebro** passa a acompanhar o cofre **Clicko - Desenvolvimento** na `main`. O README aponta aos dois índices e o [guia dos cofres](../Como%20manter%20o%20cofre.md) descreve a abertura e atualização no Obsidian.
- **Motivo.** A equipe recebia o cofre técnico pelo Git, enquanto as notas audiovisuais ficavam numa pasta pessoal. Agora as duas coleções acompanham o mesmo histórico.
- **Verificação.** Conferidos no clone local os índices, destinos relativos e as 66 notas importadas. Referências de mídia local mantêm o nome no texto e apontam conceitualmente para o acervo da produção.

## 09/12/2026 · Direção visual compartilhada

A consulta de timeline reúne as pendências de direção por ficha. O catálogo orienta sete decisões com a Sol e o parecer diferencia descrição e evidência vinculada. Veja [[Direção de arte a partir da Sol]].

## 08/12/2026 · Verificação da Clicko antes da próxima produção

O `status` do MCP informa o modo de intercâmbio antes de criar o projeto. A mesma consulta de capacidade alimenta o briefing da cena. O teste verifica Blender em fila local, fila isolada com sinal de atividade recente e opção por arquivos.

A sessão MCP em stdio consultou a cópia do projeto técnico de Cheguei no perfil local com provedores pagos desabilitados. Recuperou a ficha de 12 quadros com relógio de áudio em 48 kHz, o retorno marcado como feito por uma revisão anterior e o A/B. A revisão continuou a mesma. O pacote Resolve existente reabriu no OpenTimelineIO com 54 quadros. Nenhum vídeo novo e US$ 0 de API. Veja [[Estúdio de Vídeo#Direção e intercâmbio por cena]].

## 08/12/2026 · Fila isolada Blender e pacote Resolve com alfa

O Blender ganhou fila Celery dedicada, manifesto e renderizador sem rede. A API confere a disponibilidade e o digest do renderizador pelo volume de intercâmbio. O worker guarda a revisão e o resultado no PostgreSQL, usa Redis para a fila e publica no armazenamento S3. O renderizador recebe o .blend e devolve quadros pelo volume. Ele fica sem acesso às credenciais dos serviços. A proposta de implantação está em `docker-compose.blender.yml`.

A prova em Docker com PostgreSQL, Redis e S3 SeaweedFS verificou o worker isolado e autenticado por manifesto. A mesma chave repetiu o ID do trabalho. A sequência de 12 quadros saiu com alfa decodificado de 0 a 255 e checksum correspondente ao objeto publicado. A segunda execução foi cancelada em 0,344 s, medidos após confirmar que o processo Blender já havia iniciado. A cena seguiu com um único retorno publicado e custo de API de US$ 0.

O pacote para Resolve mantém o WebM original e liga o OTIO à cópia ProRes 4444. Na sequência de 54 quadros de Cheguei, a cópia manteve 12 quadros e canal alfa, com o checksum do original no manifesto. O Cavalry 2.8.1 foi instalado e o primeiro uso depende de autenticação Canva. A validação em Resolve depende de instalar o aplicativo. A fila segue sem ativação no ambiente publicado. Veja [[Estúdio de Vídeo#Fila isolada do Blender]].

## 08/12/2026 · Direção por cena e intercâmbio audiovisual

O MCP passa a levar expectativa, descoberta, prova visível, lacuna de material, intenção sonora e pergunta de revisão da ficha ao manifesto da cena. A ida e volta conserva o arquivo editável e registra alternativas por revisão. O diretor faz o A/B e aplica o resultado pelos comandos existentes. A Clicko valida duração, geometria, relógio, transparência e WAV PCM de 48 kHz. A ingestão de uma sequência numerada conserva alfa em FFV1.

A fila local executou o Blender 3.4.1 em contêiner isolado. Sobre 12 quadros da tomada de Cheguei, o retorno WebM entrou na montagem pelo MCP. Usar o decodificador VP9 com alfa eliminou o preto introduzido pela leitura padrão. Nos cinco quadros amostrados, o erro médio RGB no canto de fundo ficou abaixo de 0,67 nível em 255. O áudio decodificado de A e B foi idêntico. O .blend saiu com bytes idênticos no ZIP da montagem editável. Outra tentativa foi cancelada durante a execução em 1,56 s e terminou sem ativo de saída. O ensaio consumiu US$ 0 de API.

O registro de arquivo local de acervo com URL, comprovante de uso e função editorial foi exercitado pelo MCP com o foley existente. O pacote OTIO reabriu com quatro pistas, 54 quadros e quatro ativos registrados. Passaram 52 testes de intercâmbio, edição e MCP, 11 do Craft legado, os testes de devlog e a verificação de tipos. A validação nos aplicativos Cavalry e Resolve e a operação da fila Blender em produção continuam em aberto. Veja [[Estúdio de Vídeo#Direção e intercâmbio por cena]].

## 08/12/2026 · Preparo de chroma e prévias por intervalo de origem

O MCP calcula os quatro cantos e gera o matte da tomada em uma operação. A região de busca limita os pixels considerados e o dedo permanece à frente da arte. A preparação registra intervalo, parâmetros e checksum da fonte. Repetir o mesmo pedido devolve o matte já salvo. A revisão da montagem permanece a mesma até aplicar a composição à timeline. A análise de quadros usa um processo separado com limite de tempo. Isso corrigiu o travamento no primeiro carregamento do NumPy com o inicializador do Windows.

Na tomada de telefone de Cheguei, a prova via MCP entregou 120 quadros em 1080 × 1920. Em sete quadros, o verde dentro do interior do matte ocupou em média 0,07% da região com a interface acompanhada e 9,94% com os cantos fixos. A diferença média na região protegida do polegar ficou abaixo de dois níveis RGB em 255. O pior erro médio por quadro na prévia de 16 quadros foi de 0,68 nível em relação ao master. O A/B preservou o áudio decodificado. O master tem o mesmo checksum da versão A. A prova reutilizou material existente e não consumiu API paga.

A montagem passou a renderizar janelas disjuntas de uma mesma composição separadamente. O teste com FFmpeg decodificou dois recortes de 12 quadros e conferiu a pose em cada uso. O motor processou 24 quadros de origem dos 132 que seriam solicitados pelo intervalo contínuo. As folgas de transição continuam incluídas. Passaram 49 testes de backend, 21 de MCP, dois de comparação no Estúdio e a verificação de tipos. Veja [[Estúdio de Vídeo#Ancoragem a uma superfície filmada]] e [[Roadmap#Próximas provas do editor]].

O upload de vídeo no MCP pede os metadados pelo espaço do projeto. A ferramenta volta a entregar duração, resolução e pistas na resposta da importação. O teste local recebeu 4 s, 1080 × 1920 e H.264 da tomada original.

## 08/12/2026 · Motion preso a uma superfície filmada

O compositor aceita uma janela de quatro pontos com chaves por grupo. Projeta os filhos em perspectiva com preservação das máscaras locais e da transparência. A validação verifica a convexidade da superfície ao longo da interpolação e a compilação retém as chaves que influenciam a janela pedida.

Em perfil isolado no Windows, o MCP compôs 120 quadros do telefone de Cheguei em 1080 × 1920. A interface acompanha o giro e preserva o polegar com uma máscara preparada pelo chroma. Nos sete quadros amostrados, a fração verde residual no interior da máscara ficou em 2,0% na versão móvel e 14,8% na referência fixa. A janela de 16 quadros iniciada no quadro 67 manteve o relógio do master, com maior erro médio RGB por quadro de 0,69 em 255 níveis. O áudio decodificado foi idêntico entre A e B, e o MP4 A tem o mesmo checksum do master. Custo externo de US$ 0. Veja [[Estúdio de Vídeo#Ancoragem a uma superfície filmada]].

## 08/12/2026 · Composição de motion ligada ao corte

O clipe de motion pode fixar uma revisão de composição por camadas. A montagem resolve os quadros de origem e passa RGB ou RGBA sem perdas por FFV1 ao compositor final. Os títulos e as formas são desenhados na resolução pedida. A prévia rápida compõe diretamente na resolução de rascunho quando há uma cena nativa. A prévia de detalhe e o master usam a resolução integral. O MP4 SDR de motion é convertido e marcado como BT.709.

O MCP permite comparar revisões da ação sem importar outro clipe. Os grupos carregam transformações, o pivô muda o centro do movimento e as curvas Bézier controlam a aceleração. Um trajeto revela o traço progressivamente, a máscara recorta a camada e a transparência deixa o movimento real aparecer no fundo. A emenda radial usa máscaras rasterizadas e um centro que pode se deslocar. O manifesto do pacote OTIO guarda as definições e a referência composta.

Em laboratório no Windows, o A/B de 180 quadros em 1080 × 1920 usou duas tomadas de Cheguei e áudio existente. Adiar a confirmação de 102 para 119 produziu diferença observável na ação entre os quadros 102 e 123, com áudio decodificado idêntico. A variante A e o master têm o mesmo SHA-256. A revisão automática aponta períodos de pouca mudança e a ficha liga o objeto nomeado à composição. A interpretação editorial continua a cargo do agente e a avaliação estética com espectador fica em aberto. Custo externo de US$ 0. Veja [[Estúdio de Vídeo#Composição visual editável]].

Em 20 execuções por condição, medidas ponta a ponta pelo MCP na janela de seis segundos, o p95 foi 10,16 s a frio e 1,00 s em cache. As metas locais eram 20 s e 3 s. O resultado se refere ao perfil de rascunho de 540 × 960 e às fontes desse ensaio.

Passaram 69 testes da bateria de backend e MCP. O teste que dependia do acervo local passou em uma execução separada com o acervo configurado. Passaram também dois testes de comparação do Estúdio e a verificação de tipos. O MP4 técnico foi decodificado por inteiro, sem intervalos pretos detectados.

## 08/12/2026 · Revelação por borda na emenda

A timeline e o MCP aceitam uma máscara direcional de imagem com posição da borda no corte, curva e suavização. A máscara reutiliza as duas folgas de origem e mantém a edição de áudio independente. O motor calcula uma linha ou coluna por quadro e a aplica com o compositor do FFmpeg. O cache considera os parâmetros dentro da janela afetada. A exportação editável conserva os valores no manifesto e inclui uma referência composta na faixa de acabamento OTIO.

No laboratório Hotspot em Windows, o A/B de 120 quadros teve áudio decodificado idêntico. A diferença acima do limiar de dois níveis médios de luminância ficou nos quadros 73–82, dentro da transição de 14 quadros. A exportação teve 157 quadros e foi comparada à prévia que começa no meio da passagem. O pacote preservou a máscara e a janela composta de 67 a 89, com limite final exclusivo. A prévia de máscara levou 9,2 s de processamento nessa execução, contra 144,7 s no protótipo que avaliava a expressão em cada pixel. São medições isoladas de laboratório. Custo externo de US$ 0. Passaram 44 testes selecionados e a verificação de tipos. Veja [[Estúdio de Vídeo#Transições entre clipes]].

## 08/12/2026 · Transições editáveis na timeline e no MCP

O MCP consulta quadros de cabeça e cauda da fonte e simula, compara, aplica e remove dissolve ou passagem pelo preto no ponto de emenda. O histórico mantém as revisões e lista o intervalo de imagem alterado. Prévia e exportação usam o mesmo cálculo por quadro. O cache considera as duas fontes quando a janela cruza a transição e mantém a relevância das janelas fora dela. O intercâmbio leva dissolve linear nativo ao OTIO quando suportado e usa a janela composta para outros casos.

Em perfil isolado no Windows, os planos existentes do papel e portal do Hotspot deram zero folgas no recorte original e 12 quadros por lado depois de preparar novos pontos de entrada e saída. O A/B de 54 quadros teve áudio decodificado idêntico e a diferença visual medida ficou dentro dos 14 quadros da passagem. A exportação de laboratório manteve os 180 quadros. A prévia que começou no meio da passagem reabriu no mesmo relógio. OpenTimelineIO leu os 180 quadros e o dissolve de sete quadros para cada lado. As ferramentas aplicaram e removeram a emenda por revisão. Custo externo de US$ 0. Consulte [[Estúdio de Vídeo#Transições entre clipes]] e [[Auditoria de emendas na Clicko]].

Passaram 43 testes selecionados de backend e MCP, seguidos de sete casos específicos após a verificação de emenda duplicada. TypeScript passou na verificação de tipos.

## 08/12/2026 · Primeiro corte do Hotspot por MCP

O projeto local foi montado com 12 planos, 11 tomadas e quatro trilhas de áudio. Cinco fichas ligam roteiro, fonte, âncora editorial e direção de som. A exportação de 41,8 s em 1080 × 1920 a 30 fps concluiu em 54,5 s de processamento, com US$ 0 de custo externo. A medição encontrou −14,8 LUFS integrados, pico verdadeiro de −6,1 dBTP e nenhum trecho preto nos limiares do teste.

A comparação de 8,4 s trocou a fonte do plano da virada e manteve o mesmo áudio, confirmado pelo hash das amostras decodificadas. A retomada sonora também ficou registrada por revisão. Durante a entrada, a sondagem opcional dos vídeos retornou 422 porque enviar_material chama o endpoint sem o workspace_id exigido. A montagem e a exportação usaram os arquivos aceitos. A composição interna dos planos permaneceu no material de origem. O ensaio local não alterou o código do Estúdio. A ficha criativa no cofre audiovisual é **Hotspot Meu ISP · A pergunta que muda de endereço**.

## 08/12/2026 · Arte, composição, pausa sonora e parecer por cena

A direção passa a guardar opções de tratamento visual, quadros de estilo e justificativa de escolha. Uma opção pode fixar a revisão da composição por camadas ou do programa. O parecer recupera as fontes, suas condições atuais, eventuais lacunas de cobertura, posições na montagem e folgas do intervalo anotado. O diretor consulta a prova, os registros de som e primeira exibição, além do custo e das métricas de processamento do projeto.

Em perfil local no Windows, Hotspot guardou dois tratamentos e manteve ligada a revisão com o sinal no quadro 10 depois de uma revisão alternativa movê-lo para o quadro 16. Startups de 42 s reabriu com a prova mapeada nos 86 quadros da pergunta. Em Volta, o recuo relativo à janela anterior foi de 20,9 dB no original. Nas remasterizações A e B, a pausa ficou 0,3 e 0,1 dB acima da janela anterior, respectivamente. Passaram 61 testes selecionados e o reteste das mudanças finais de folgas e parecer passou em três casos. O ensaio usou os arquivos existentes e não fez render ou chamadas pagas. A escuta e a primeira exibição seguem como avaliações editoriais. Veja [[Estúdio de Vídeo]].

## 08/12/2026 · Revisão de viradas pelo MCP

A ficha ganhou marcadores de entrada da pergunta e da retomada. Na revisão editorial, uma pausa de comparação mostra em quais quadros a prova anotada saiu do alcance da montagem. Uma pausa de antecipação consulta a janela de preparação antes da pergunta. A resposta tem marca própria. A auditoria trabalha com a timeline e os intervalos anotados.

O MCP, em perfil isolado no Windows, localizou 42 quadros sem prova mapeada em Startups de 30 s, de 16,60 a 18,00 s. No corte de 42 s, a prova cobriu os 86 quadros da pergunta até a retomada. Em Volta, confirmou 14 quadros de preparação a partir do ponto anotado, antes da frase, e manteve a confirmação da restauração aos 29,00 s. Passaram 55 testes selecionados de backend e MCP. O ensaio reaproveitou três arquivos existentes, sem render ou chamadas pagas. Veja [[Estúdio de Vídeo]].

## 08/12/2026 · Decupagem e continuidade pelo MCP

O MCP ganhou leitura e escrita da cobertura da ficha sobre uma revisão. A direção guarda a ordem de planos, o recorte da fonte, a função, as notas de continuidade e a janela de leitura. A consulta informa funções sem fonte disponível e emendas sem nota. Na timeline de motion, projeta os recortes e as janelas de leitura, respeita a ocorrência escolhida e sinaliza fonte cujo checksum mudou.

O ensaio local no Windows usou quatro itens existentes do Aurora. Com grãos e xícara, a consulta indicou ausência do plano de ação. Ao acrescentar o filtro, recuperou as três funções previstas. No rascunho a 30 fps, o gesto ficou nos quadros 45–135 e a janela de leitura nos quadros 60–98, com limite final exclusivo. Passaram 53 testes selecionados de backend e MCP. O ensaio registrou a decupagem e criou um rascunho isolado com material existente. Não houve render nem chamadas a APIs pagas. Veja [[Estúdio de Vídeo]].

## 08/12/2026 · Busca por ação observada na cena

A ficha separa a ação exigida da observação em uma janela de material. A busca pelo MCP usa assunto, ação, estado inicial e resultado. Ela prioriza correspondências nos campos anotados e informa quando só há contexto, análise pendente ou um candidato com acesso indisponível. O diretor consulta a evidência e decide. O checksum e o relógio continuam associados à janela. O caminho de texto livre e função editorial conserva o contrato anterior.

Em perfil isolado no Windows, o MCP recebeu quatro vídeos existentes do Aurora. Antes da anotação do filtro, a busca indicou lacuna. Depois, o intervalo de 0 a 4,5 s de água clara sobre o pó veio em primeiro e o plano de café já extraído ficou como contexto. A ficha reabriu com a correspondência registrada. Passaram 52 testes do backend e do MCP, incluindo preservação da busca anterior e invalidação de observações na troca do recorte ou checksum. O ensaio usou apenas arquivos existentes e consumiu US$ 0 de API. A correspondência é lexical sobre anotações, com inspeção do vídeo a cargo do diretor. Veja [[Estúdio de Vídeo]].

## 08/12/2026 · Composição visual por camadas e A/B de Pix para acesso

A direção pelo MCP ganhou revisões de composição com câmera, profundidade, luz, máscaras, títulos e objetos. O worker compila as camadas e curvas que alcançam a janela solicitada. A montagem ganhou snapshots de alternativas que incluem fontes autorizadas e seus checksums. O teste aplicou uma alternativa, restaurou a base e recusou promover um arquivo que mudou depois da prévia.

O ensaio isolado usou 8 s do Hotspot com o mesmo áudio nos dois lados. As cinco edições de teste conservaram o arquivo em cache da janela que permaneceu intacta. Para janelas de 2 s no Windows, cinco medições por condição deram p50/p95 de 12,66/17,17 s na renderização fria, 10,73/12,59 s depois de editar um controle e 1,43/1,65 s em cache. São tempos pelo MCP, com polling e execução. O ensaio usou apenas o acervo e não consumiu API paga. Veja [[Estúdio de Vídeo]].

A abertura do projeto no Chrome revelou uma incompatibilidade entre o histórico de execuções e os registros de composição. O histórico foi ajustado e o player real reproduziu os dois lados da comparação refinada, preservando o quadro 2 e o instante de 0,083 s. Passaram 47 testes selecionados em Python e a checagem TypeScript.

## 07/12/2026 · Prova visual, escuta e primeira exibição no MCP

A direção ganhou uma leitura de roteiro, materiais, marcador de prova, título, resposta e som sobre a mesma revisão. O agente pode pedir à Clicko o intervalo real de leitura depois do recorte, consultar as fichas da Sol ou escolher um material pela função que está faltando. O início e o retorno de um motivo podem ser relacionados por ficha. As escolhas vêm do diretor.

A comparação A/B passou a aceitar escolhas sonoras por lado, incluindo voz isolada entre as camadas dirigidas, retirada de ambiente e troca de tomada com ganho comparável. O relatório permite ligar a primeira exibição a uma ficha e ao corte observado. Registra se a descoberta ocorreu antes da resposta quando os dois tempos existem. A auditoria do editor fica visível no histórico.

No Windows, a integração abriu os dois cortes de Startups, Volta e Hotspot do acervo. Usou as janelas das fichas para conferir a vinculação e detectou perda do tempo planejado após recortes de teste. Os arquivos de origem foram usados em projetos isolados, com zero chamadas pagas e zero vídeos gerados. A homologação avaliou o contrato de direção e a leitura das janelas. A reação de espectadores permanece sem medição. Veja [[Estúdio de Vídeo]].

## 07/12/2026 · Montagem profissional e revisão A/B

Registramos o [plano em Markdown](../../docs/plans/2026-12-07-clicko-montagem-profissional.md) antes da implementação. A timeline passou a simular e aplicar emendas por revisão, fixar versões de sequências editáveis, guardar tomadas alternativas e mixar o som de cada opção A/B antes da escolha. O MCP conduz as operações, a comparação, a restauração e a exportação editável. O Estúdio permite percorrer a emenda, alternar no mesmo quadro e escutar o diálogo isolado.

O ensaio local usou Hotspot e Startup em duas janelas de 6 s, com 180 quadros cada. Um ripple de quatro quadros moveu a emenda de 60 para 56. O título e o efeito sonoro entraram juntos nos quadros 65 e 61, respectivamente. A voz permaneceu no quadro 15 e as duas faixas isoladas coincidiram por checksum. A API confirmou aplicar a alternativa e restaurar a base. No Chrome, a troca do player manteve o quadro de montagem 202. Vinte trocas com a mídia carregada tiveram p50 de 19,05 ms e p95 de 23,5 ms. O componente foi exercitado com as prévias reais e uma fonte de dados de teste. As ferramentas do MCP também exercitaram os endpoints no teste de integração.

O ensaio de escala montou 90 s com 60 planos, oito camadas simultâneas e três sequências no projeto de teste. Uma troca de tomada e a mudança de posição de duas sequências conservaram a prévia em cache para a abertura, com o mesmo checksum.

No Windows, em um Intel Core i5-12450H, 20 execuções locais por cenário mediram p50 de 7,41 s e p95 de 7,88 s com renderização e p50 de 0,25 s e p95 de 0,33 s em cache. São tempos da requisição ao fim da execução local, com saída 540 × 960 a 30 fps. Os ensaios de áudio rodaram FFmpeg nas cinco cadências previstas. O pacote reabriu pela biblioteca OpenTimelineIO com fontes, marcador e diálogo. A exportação repetida preservou o manifesto e o serviço recusou mídia ausente e licença expirada. Falta testar o relink no DaVinci Resolve. Homologação com US$ 0 de API. Confira [[Estúdio de Vídeo]].

## 07/12/2026 · Motion por camadas no MCP

Novos motions abrem na timeline editável pelo MCP. O agente pode ajustar uma camada, comparar dois trechos da mesma revisão, escolher uma alternativa, restaurar uma versão e consultar materiais e eventos. As prévias são separadas das entregas. As cenas programáticas guardam o relógio absoluto, a origem, os parâmetros e a versão do worker, com reaproveitamento de janelas verificadas.

A ficha de cena passou a relacionar roteiro, elementos e tempo de leitura da prova. Um evento pode mover junto um destaque ou um efeito sonoro, preservando a posição de faixas independentes. A direção de voz guarda tomadas por frase e indica ganhos comparáveis quando há medidas. O relatório distingue fila, processamento, prévias, som e avaliações humanas.

No Windows, passaram 16 testes do MCP e 30 testes selecionados do backend. O MCP também teve as ferramentas verificadas por stdio. A verificação usou contratos reais, compilação de planos e renderizadores simulados, com US$ 0 em API. Os testes novos entraram no conjunto obrigatório do CI. A reprodução real das novas prévias e a qualidade do próximo filme continuam pendentes. Veja [[Estúdio de Vídeo]] e o [plano da entrega](../../docs/plans/2026-12-07-clicko-motion-timeline-mcp.md).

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

09/12/2026 · Direção de arte da Sol. Integrados estudo dos 105 intervalos, ensaio e dez decisões com alternativas ao backend, ao MCP e ao repertório da direção. Documentação em [[Direção de arte a partir da Sol]]. Ambiente local Windows, verificação por leitura de mídia e testes offline.

09/12/2026 · Continuidade de motion. A revisão editorial passou a mostrar cada emenda com prova, roteiro e som dos planos vizinhos. O MCP e o catálogo de direção compartilham 19 guias. Referência técnica em [[Direção de arte a partir da Sol]]. Verificação local Windows com testes de timeline, catálogo e ponte MCP.

09/12/2026 · Após a comparação de Até a mesa com o primeiro Hotspot e a Sol, o guia de direção de motion passou a orientar a comparação de abertura, virada e consequência em repouso. Parecer no cofre audiovisual em [[Hotspot Meu ISP - Até a mesa]]. Verificação por quadros dos arquivos existentes.

09/12/2026 · A Clicko passou a registrar estado herdado, mudança visível, consequência e razão de enquadramento na ficha. A revisão reúne esses dados perto da janela de prova e da anotação da ação. Ver [[Direção de arte a partir da Sol]]. Validação local das consultas de timeline, fichas e MCP.

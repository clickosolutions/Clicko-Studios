# Mapa do produto

- Calendário: `src/components/EditorialCalendarView.tsx` e `src/operations/calendarQueue.ts`. Um planejamento pode indicar rede sem conta. O envio exige conta autorizada e confirmação da fila. Para editar um rascunho sem aprovação ou histórico de envio, abra os detalhes. Para reutilizar um conteúdo já enviado ou cancelado, duplique como rascunho e confira anexos e consentimento.

- Conversa por voz: chat e assistente flutuante compartilham `src/klic/KlicVoiceSession.tsx` e `src/hooks/useKlicVoice.ts`. Escolha de voz por usuário e ambiente neste navegador. Piloto offline opcional em `server/voice/local.ts` e `scripts/klic-voice.py`; instalação em `docs/klic-local.md`. O servidor público mantém os provedores anteriores.

- KLIC operacional: seguidores, inscritos, agenda e análises por publicação usam registros autorizados dos serviços. Ver `server/klic/operationalAnswer.ts` e `server/klic/socialInsights.ts`. Na sincronização de Analytics, `server/integrations/postMetrics.ts` lê até dez posts (quatro no Threads) e guarda a amostra no registro diário da conta. Sem histórico retroativo garantido. A resposta de Analytics distingue postStatus available, empty, unavailable e not_enabled. A amostra só entra na KLIC se o vínculo cliente/conta continuar válido.
- Perguntas: “Analise a publicação ID Ab_C”, “Qual post teve mais visualizações no YouTube?”, “Quais recomendações estratégicas para o Instagram?”, “Quais clientes precisam de atenção?”. Comparação de totais acumulados por conta e formato informado, não taxa nem causalidade. Alertas da carteira exigem nome e vínculo no servidor. A fila consultada é a da Clicko, não toda a atividade da rede.

- KLIC em CPU: `npm run dev:klic` inicia o perfil privado com o provedor de conversa local. `npm run check:klic` exercita duas mensagens reais em armazenamento temporário. Consulte [operação do piloto](../../docs/klic-local.md).

- KLIC → Imagem: pedidos de produção local geram uma proposta. O link em /studios/image/edit identifica documento e tarefa, consultados na sessão ativa. A aplicação exige confirmação e revisão compatível. Exportar PNG usa a revisão salva como parte da chave de idempotência. Não equivale a geração por modelo de difusão.

- Threads na prévia: configurar THREADS_APP_ID, THREADS_APP_SECRET e THREADS_REDIRECT_URI somente no servidor. Callback /api/integrations/oauth/callback na origem pública. Permissão solicitada: threads_basic. A presença de credenciais não comprova o vínculo real.

- LinkedIn suspenso por decisão de produto. Em `server/integrations/types.ts`, `suspendedProviders` controla o registro ativo e a fila. O ID continua válido para ler dados históricos. Para reativar, revisar agendamentos vencidos antes de liberar a fila, restaurar opções e configuração, verificar a Página da empresa e validar OAuth real.

- Conexões: a prévia mantém a variável legada CLICKO_YOUTUBE_TRIAL para compatibilidade. Meta e TikTok dependem de credenciais completas. Além de restringir as rotas, o modo de prévia não registra o executor de publicações agendadas. A conexão de um perfil não comprova permissão para publicar nem valida uploads.

- TikTok: Login Kit Web no Sandbox Clicko Login. No código local, plano gratuito e prévia solicitam apenas user.info.basic. As rotas de conexão na prévia exigem TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET e TIKTOK_REDIRECT_URI no servidor. Não cadastrar segredos na Vercel estática.

- Homologação limitada: CLICKO_YOUTUBE_TRIAL=true apenas no Render clicko-studios.onrender.com com a origem pública da prévia. O roteador limita os caminhos antes de encaminhá-los aos controles normais de autenticação, permissões e plano. /api/ready/youtube testa identidade e repositório social, não o canal; /api/ready segue indisponível enquanto o Studios não estiver integrado. Usar a mesma variável no stage-auth-vercel.mjs somente para esta prévia. A implantação completa não usa a flag e exige a ponte audiovisual.

- Neon: `clicko_auth_runtime` para `clicko_auth` e `clicko_social_runtime` para `clicko_social`. URLs diretas salvas no Render sem deploy. Verificar login real no backend. A configuração completa de um provedor exige chave de criptografia dos tokens no preflight de produção.

- Homologação Neon: no projeto clicko-studios (São Paulo), branch padrão production, clicko_auth tem a estrutura de identidade v1 e estado vazio v4; clicko_social tem as revisões 001 a 005. Usar acessos de execução separados, sem propriedade ou DDL, endpoint direto com TLS validado pelo servidor e URLs sem parâmetros. Não usar o proprietário no Render. A prontidão completa inclui o serviço Studios, não apenas o PostgreSQL.

- YouTube público: origem escolhida `https://clicko-studios-previa.vercel.app` (PUBLIC_APP_URL). A URI autorizada do cliente Web e GOOGLE_REDIRECT_URI no Express devem coincidir: `https://clicko-studios-previa.vercel.app/api/integrations/oauth/callback`. Nem a página inicial nem o localhost são o retorno desta homologação. API de homologação ativa; consentimento e leitura de canal ainda não validados. Não versionar o JSON do cliente.

- YouTube: login Google com seleção de conta, PKCE e youtube.readonly. A descoberta consulta canais do usuário autenticado; sem canal não há vínculo. Estatísticas representam totais do canal, preservando zero, ausência e privacidade dos inscritos. O cliente OAuth web é configurado no servidor com GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REDIRECT_URI. Sem permissão de upload.

- Em Conectar conta, o ID de Página do Meta Business Suite é uma opção de recuperação quando a descoberta automática falha. Apenas para Facebook Login: guardar a pista numérica no estado OAuth de uso único, validar a autorização atual e alvos explícitos, obter um token da Página, verificar aplicativo e identidade via Graph e exigir confirmação na Clicko. Não há ID padrão nem reutilização de autorização removida. O login direto do Instagram não depende desse fluxo.

- Meta: se a consulta expandida não resolver a Página, consultar a listagem mínima de IDs quando necessário. Priorizar os alvos de pages_show_list; na ausência deles, aceitar como pistas apenas IDs da listagem atual e de pages_read_engagement concedida. Exigir resposta com ID correspondente e token de Página para o vínculo via Página. Distinguir Página ausente, acesso negado, Página sem Instagram e perfil ilegível. Em caso de falha, oferecer revisão em Integrações comerciais, sem revogar o aplicativo.

- Instagram sem vínculo local: se a Meta não listar Páginas, verificar também os IDs de instagram_basic no token válido do app e o perfil retornado pelo Graph. Exigir confirmação na Clicko. A ação “Escolher Página no Facebook” solicita uma nova autorização para Instagram; no Gratuito pode usar o seletor de Páginas do mesmo aplicativo. A Página não é salva como conexão do Facebook e não substitui a permissão instagram_basic.

- Conexões: `ConnectedAccountsView.tsx` e `ConnectedAccountsView.css` usam superfícies e cores do Creative Workspace. O painel reúne o resumo, as contas e os atalhos; os atalhos usam classes próprias para não herdar o fundo coral da ação principal. A distribuição responde à largura útil do painel.

- Conexões: cada conta tem duas ações. Sincronizar atualiza o perfil e passa a Reconectar quando é necessária nova autorização. Desconectar exige confirmação e remove apenas o vínculo selecionado na Clicko. Na Meta, a permissão compartilhada do aplicativo não é revogada para não afetar outras contas.

- Conexões: o login direto de Instagram profissional usa INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET e INSTAGRAM_REDIRECT_URI no servidor (callback /api/integrations/oauth/callback). Sem essas credenciais, permanece o fluxo via Facebook. O estado OAuth e os metadados do vínculo preservam o método de cada conta na sincronização, renovação e publicação. A Clicko não recebe senhas.

- Reconexão do Instagram via Meta: com uma única Página conectada e nenhum Instagram, o botão consulta POST /api/integrations/instagram/linked-profile. A autorização de Página deve pertencer ao mesmo usuário e ambiente, incluir instagram_basic e corresponder ao app e à Página na Meta. Após confirmação do @, o servidor revalida o perfil, mantém a associação de cliente e grava apenas um novo vínculo de leitura. Não restaura agendamentos nem substitui vínculos existentes.

- Conexões: `/me/accounts` paginado e, sem Páginas utilizáveis, consulta dos IDs de `pages_show_list` no token do aplicativo via `/debug_token`. Exigir identidade e token de Página da Meta. O retorno de uma conta aponta para o ID interno no fragmento; a tela confirma o vínculo pela lista autenticada do ambiente, sem abrir Detalhes automaticamente.

- Login do Facebook para Empresas: o servidor usa `META_FACEBOOK_FREE_CONFIG_ID` ou `META_INSTAGRAM_FREE_CONFIG_ID` para o Gratuito; os demais planos usam `META_FACEBOOK_CONFIG_ID` ou `META_INSTAGRAM_CONFIG_ID`. A configuração usa token de usuário. Sem ID numérico, a autorização continua com escopos explícitos do respectivo plano.

- OAuth Meta: `server/integrations.ts` consulta o plano no servidor antes de gerar a URL. Em `server/integrations/providers/meta.ts`, Gratuito solicita apenas `pages_show_list` e `pages_read_engagement` para Facebook, mais `instagram_basic` para Instagram. Os demais planos mantêm os escopos anteriores. Ao migrar de plano, reautorizar a rede para obter permissões adicionais.

- Plano único: `server/governance.ts` e `backend/app/plan_policy.py` ativam o Gratuito por padrão. O catálogo não oferece contratação e o checkout fica bloqueado. Todos os módulos disponíveis conforme perfil, papel e escopo. KLIC e Studios mantêm cotas e controles de custo. O acesso corporativo inclui 16 vagas. Configurações de leitura das prévias e autorizações OAuth continuam independentes da oferta. A variável privada `CLICKO_PAID_PLANS_ENABLED=true` é reservada ao modo legado; rever a interface antes de retomar vendas.

Contas Conectadas: `src/components/ConnectedAccountsView.tsx` → `server/integrations.ts`. Testar e sincronizar usam o ID da conexão e conferem o perfil retornado. A coleta de métricas é separada. Para a KLIC, `server/klic/attachmentProcessing.ts` usa IPC no Windows e worker_threads nos demais sistemas, com o mesmo parser em `attachmentWorker.ts`.

Hospedagem atual de https://clicko-studios-previa.vercel.app: prévia estática do job clicko-preview. Sem API ou login funcional. Para a versão autenticada usar scripts/stage-auth-vercel.mjs com CLICKO_API_ORIGIN HTTPS distinta e validada, substituir a publicação estática nesse destino e verificar com scripts/check-public.mjs. Não ativar um deploy autenticado avulso que o próximo CI estático sobrescreva.

Frontend público: a origem anterior foi retirada. A homologação exige PUBLIC_APP_URL HTTPS explícita e a origem privada do proxy é configurada separadamente.

[[Estabilização 04]] — Biblioteca privada e acervo local coexistem; agendamentos exigem instante com fuso; identidade e social em bancos separados. Não publicado.

Infraestrutura e separação de ambientes: [[Homologação pública 02]]. Identidade, permissões do banco, entrega de e-mail e critérios de liberação: [[Homologação pública 03]].

A Clicko reúne contexto de marca, planejamento, criação de conteúdo e acompanhamento da operação. Consulte o estado de cada entrega no [[Roadmap]].

| Área | O que faz | Onde começar |
|---|---|---|
| Dashboard e navegação | Apresenta a operação e o acesso às áreas por conta | [Sidebar](https://github.com/vexel-bot/res/blob/main/src/components/Sidebar.tsx) |
| Studios | Mantém briefing, materiais, entregas e revisão de imagem, publicidade e vídeo | [Ponte dos Studios](https://github.com/vexel-bot/res/blob/main/server/studios/proxy.ts) · [[Estúdio de Vídeo]] |
| KLIC | Apoia o trabalho com o contexto autorizado da conta | [Arquitetura da KLIC](https://github.com/vexel-bot/res/blob/main/docs/klic-central-architecture.md) |
| Clientes, equipe e permissões | Define identidade, acesso e contexto de trabalho | [Governança](https://github.com/vexel-bot/res/blob/main/server/governance.ts) |
| Biblioteca e acervo | Organizam materiais, listam arquivos de projetos antigos e permitem download com o escopo do cliente | [API de arquivos](https://github.com/vexel-bot/res/blob/main/backend/app/routers/assets.py) · [Consulta ao acervo](https://github.com/vexel-bot/res/blob/main/backend/app/routers/studio_archive.py) |
| Calendário, aprovações, conexões e analytics | Organiza a operação, a revisão e as integrações | [Mapa central da Clicko](https://github.com/vexel-bot/res/blob/main/docs/evolution/2026-10-29-documentacao-sistema.md) |
| Evolução | Expõe o catálogo de registros pela aplicação | [Catálogo versionado](https://github.com/vexel-bot/res/blob/main/docs/evolution/catalog.json) |

## Como o código se conecta

O frontend React apresenta a navegação e os formulários. O servidor Express resolve a sessão e o contexto da conta. Para os Studios, encaminha as operações ao FastAPI pela ponte autenticada. A API guarda projetos e trabalhos. Os workers executam as tarefas de mídia, e o armazenamento entrega os arquivos ao usuário autorizado.

O FFmpeg executa a montagem no worker de mídia. A geometria da KLIC está em `src/klic/face`, com origem registrada no próprio módulo. O [acervo técnico](https://github.com/vexel-bot/res/blob/main/docs/studios/archive/README.md) identifica a revisão para recuperar Crafts, o demonstrador separado e os candidatos experimentais. A verificação das rotas e da montagem usa `npm run verify:studios`.

O [mapa central da Clicko](https://github.com/vexel-bot/res/blob/main/docs/evolution/2026-10-29-documentacao-sistema.md) é uma referência histórica de 29/10/2026. Para a montagem de vídeo após a migração de novembro, consulte [[Estúdio de Vídeo]].
- Planos na prévia YouTube: o seletor usa billing/catalog e a sessão autenticada para no_plan/free. Apenas billing/free permite ativação. Outros estados consultam billing/status no backend atualizado.

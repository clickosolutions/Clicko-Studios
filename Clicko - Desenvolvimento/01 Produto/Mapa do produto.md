# Mapa do produto

Contas Conectadas: `src/components/ConnectedAccountsView.tsx` → `server/integrations.ts`. Testar e sincronizar usam o ID da conexão e conferem o perfil retornado. A coleta de métricas é separada. Para a KLIC, `server/klic/attachmentProcessing.ts` usa IPC no Windows e worker_threads nos demais sistemas, com o mesmo parser em `attachmentWorker.ts`.

Prévia estática: https://clicko-studios-previa.vercel.app — workflow CI, job clicko-preview. Sem API, login funcional ou dados reais. Não usar como callback. O pacote exclui protótipos e o servidor.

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

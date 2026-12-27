# Homologação pública 03 — estabilização local

Branch integracao/homologacao-02, base 1abd10053e67242e03496880f0770a4c4dbd5ea6. A versão desta nota é o commit de entrega (git log -1 --format=%H -- caminho-da-nota). Main preservada em 4916a08fd27a026d0295b2fd3a4182254080a103. Backup verificado pre-missao3-1abd100.bundle fora do clone, árvore inicial limpa. Sem transferência em bloco, alterações no checkout original, push ou deploy. Ver [[Homologação pública 02]] para a divergência com a versão servida pela Vercel. Não assumir equivalência de código.

## Dependências — CONCLUÍDO E VALIDADO no npm audit

5 altos e 4 moderados em produção antes; depois, npm audit e npm audit --omit=dev: zero. Inclui atualização de Vite no ambiente de build. Isto não certifica ausência de falhas desconhecidas nem cobre imagens ou pip.

| Pacote | Antes → seleção aplicada | Consumidor e cuidado |
|---|---|---|
| express | 4.22.2 → 4.22.3 | direto, rotas HTTP; mantida API 4 |
| body-parser | 1.20.8 → 1.20.9 | Express, interpretação de corpo |
| qs | 6.16.0 → 6.17.2 | Express/parser, formulários e queries aninhadas |
| exceljs | 4.4.0 mantida | direto; alerta herdado, corrigido sem downgrade |
| unzipper | 0.10.14 → 0.12.5 | override transitivo ExcelJS; revalidar planilhas reais grandes |
| mammoth | 1.12.2 → 1.13.1 | direto, extração DOCX na KLIC |
| protobufjs | 7.6.5 → 7.6.6 | dependência Google/gax, serialização |
| semver | 6.3.1 → 6.3.2 e 7.8.5 → 7.8.6 | Babel e sharp; sem unificar majors |
| ws | 8.21.1 → 8.23.4 | transporte SDK Google; sem validar chamadas pagas |
| vite | 6.4.5 → 6.4.6 | desenvolvimento e empacotamento |

## Identidade — IMPLEMENTADO, AGUARDANDO CONFIGURAÇÃO

server.ts e server/governance.ts preservam os controles oficiais de sessão, workspace e throttling. server/security centraliza migração, snapshot revisionado, worker PostgreSQL e entrega. A falha de persistência impede resposta de sucesso e cookie. POST /api/governance/auth/session/revoke-others, GET/POST /api/governance/auth/preferences (409 para revisão antiga), redefinição invalida sessões e tokens. App, LoginView e AcceptTeamInvite recebem links com fragmento; convite de equipe com hash, rotação no reenvio e senha da conta preexistente. SettingsView sincroniza somente o grupo de preferências validado; DEV local continua local. Não houve substituição do módulo de operações, migração de dados privados, implantação de 2FA ou sincronização universal de configurações. Convites de clientes são um fluxo separado.

E-mail: usar domínio remetente verificado e testar em caixa controlada antes de definir AUTH_MAIL_VALIDATED=true. Configurar RESEND_API_KEY, AUTH_MAIL_FROM, AUTH_OUTBOX_KEY (32 bytes aleatórios em base64, estável, backup separado) e PUBLIC_APP_URL. Manter AUTH_EMAIL_VERIFICATION_REQUIRED=false até comprovar entrega, confirmação, recuperação e convite reais em ambiente restrito. Depois habilitar e repetir cadastro; sem configuração válida o servidor deve recusar a exigência. Fila cifrada na transação, tentativas e consulta de estado; 202 ou aceitação não são entrega. Monitorar atrasos e falhas, não reenviar cegamente após a [janela de idempotência](https://resend.com/docs/dashboard/emails/idempotency-keys). [Estado no provedor](https://resend.com/docs/api-reference/emails/retrieve-email). Sem chaves reais ou envio nesta missão.

## PostgreSQL — CONCLUÍDO E VALIDADO localmente

1. Criar bases privadas distintas de identidade e social, TLS verificado, sem parâmetros na URL de identidade. Reservar papéis de migração proprietários separados de logins de execução NOSUPERUSER NOCREATEDB NOCREATEROLE, sem CREATE no schema, sem associação aos proprietários. Evitar pool transacional para a conexão que mantém o lock de sessão.
2. Em job isolado após build, NODE_ENV=production e AUTH_MIGRATION_DATABASE_URL somente no job: node dist/migrate-identity.js --initialize-empty exclusivamente em base nova. Não importa JSON existente. Não inicializar sobre dados; exigir exportação, conversão e conferência segregadas antes de transferir contas existentes.
3. No job social fornecer SOCIAL_DATABASE_URL do migrador e SOCIAL_DATABASE_SSL=require, executar npm run migrate:social. 001 conexões e estado OAuth, 002 snapshots, 003 unicidade de conexão (resolver duplicatas manualmente antes, sem apagar), 004 agenda, 005 Radar. Não executar DDL ao iniciar Express. Em schema exclusivo conceder USAGE e SELECT/INSERT/UPDATE/DELETE nas tabelas de dados, apenas SELECT em identity_migration e clicko_schema_migrations. Retirar URLs administrativas do runtime.
4. Runtime: AUTH_DATABASE_URL e SOCIAL_DATABASE_URL de execução. Um Express escritor por base; conflito exige investigar e reiniciar após conferir persistência. Medir bloqueio do event loop pelo worker síncrono e custo do snapshot antes de escalar. Não usar réplicas escritoras concorrentes.
5. scripts/qa-postgres.mjs: cluster PG18 temporário com SCRAM, migrações sociais duas vezes, runtime restrito, cadastro HTTP com confirmação obrigatória em teste, fila cifrada com transporte controlado, reinício e conflito, conexão cifrada, isolamento, deduplicação, disputa de agendamento e consumo único OAuth. pg_dump/pg_restore em outra base validou cinco marcadores e uma conexão. Não prova restauração da identidade (schema do teste removido antes do dump), anexos ou chaves. Backups diários cifrados fora do host, retenção alvo 30 dias, restauração mensal sem saída de rede com conferência de vínculos e checksums: política proposta, não agendada.

## Infraestrutura — PARCIAL, sem contratação

Valores indicativos em USD/mês, sem impostos, tráfego adicional, processamento de mídia ou domínio. Confirmar preço e capacidade antes de contratar.

- Principal para homologação pequena: [Railway](https://docs.railway.com/pricing/plans), Hobby a partir de US$ 5 com consumo incluído até esse valor, não orçamento total. Medir CPU/RAM, Postgres, volumes e saída de todos os serviços; revisar plano permitido para uso comercial. Express sempre ativo com TLS de borda, PostgreSQL privado, worker de e-mail no processo e jobs separados quando necessário. [Volumes](https://docs.railway.com/volumes) persistentes por serviço e backups externos; indisponibilidade na troca de instância precisa ser prevista. Menor manutenção; não escalar horizontalmente o escritor. Não depender de créditos de avaliação.
- Alternativa: [VPS Linux](https://www.digitalocean.com/pricing/droplets) 2 GiB/1 vCPU cerca de US$ 12, com [PG gerenciado](https://www.digitalocean.com/pricing/managed-databases) a partir de cerca de US$ 15, total de referência US$ 27+; armazenamento, snapshots e máquinas para workers à parte. Dimensionar por carga, não assumir que a máquina básica suporta mídia. Caddy/TLS, firewall, atualizações, supervisão, backups e capacidade ficam sob responsabilidade da equipe. PG na própria VPS reduz a conta mas compartilha falhas.
- [Render Free](https://render.com/docs/free): US$ 0, suspensão por inatividade, disco efêmero e limitações do banco gratuito. Descartado para operação contínua; plano pago precisa de banco, armazenamento e workers dimensionados separadamente.

Dockerfile: build Node 22, worker e SQL incluídos na imagem, processo node não root, montar /app/.clicko-data gravável e persistente. NODE_ENV=production, PORT=3000, PUBLIC_APP_URL=https://clicko-studios.vercel.app, SOCIAL_STORAGE_DRIVER=postgres, SOCIAL_DATABASE_SSL=require, SOCIAL_TOKEN_ENCRYPTION_KEY e, na rotação, SOCIAL_TOKEN_ENCRYPTION_PREVIOUS_KEYS. CLICKO_KLIC_DATA_FILE e CLICKO_CONVERSATIONS_DIR no volume, chaves de IA somente no servidor, nenhum bypass DEV. CLICKO_STUDIOS_ORIGIN e CLICKO_STUDIOS_BRIDGE_SECRET na rede privada da ponte já existente. Verificar /api/health e /api/ready (inclui Studios), reinício, 401 e logs sem dados confidenciais. Docker indisponível aqui; validar imagem e permissões no host antes de usar.

## Biblioteca — PARCIAL

Manter navegador → API autorizada → ponte privada existente → FastAPI. Metadados, associações, pastas e lixeira no banco persistente do serviço; STORAGE_PATH em volume privado persistente do backend (não confundir com o volume Node), compartilhado com os workers autorizados, nunca servido como diretório estático. Bloquear subida do serviço sem montagem verificada. Backup conjunto banco/volume com escritas pausadas. Para escalar, exigir armazenamento compartilhado compatível antes de adicionar instâncias. Não trocar caminhos ou migrar objetos nesta etapa. Provar com dois dispositivos e contas distintas: upload → pasta → download com checksum → negação cruzada → lixeira → restauração → reinício e leitura. Os testes da Biblioteca de identidade não certificam o fluxo completo. Sem mudança nos Studios ou comprovação de volume remoto.

## Proxy — BLOQUEADO

Vite local não é proxy de produção. Preservar deploy/homologacao.json e usar scripts/stage-auth-vercel.mjs somente com PUBLIC_APP_URL e CLICKO_API_ORIGIN HTTPS real e distinta. Sem configuração, PUBLIC_HTTPS_ORIGIN_REQUIRED observado. O preparador exige JSON sem cache em health/ready e dois 401 antes de gerar rewrite /api e CSP. vercel.json inclui /accept-invite. Após autorização conferir no proxy real Origin, Set-Cookie Secure/HttpOnly/SameSite, retorno OAuth, anti-cache, CSP, ausência de redirecionamento indevido e negação de sessão inválida. A URL pública atual passou 1 de 40 verificações de scripts/check-public.mjs; 39 falhas. Não é a build desta branch.

## OAuth — IMPLEMENTADO, AGUARDANDO CONFIGURAÇÃO; 0/8 homologadas

Callback de todas as variáveis de retorno e do painel do app: https://clicko-studios.vercel.app/api/integrations/oauth/callback. Escopos padrão solicitados, não prova de aprovação. Verificar por rede domínio, termos e políticas, testadores, consentimento, retorno, cancelamento, expiração, renovação se disponível, desconexão, negação entre workspaces e permissões concedidas. Não registrar códigos, cookies ou tokens. Escrita somente com autorização separada.

| Rede | Variáveis | Escopos | Configuração e teste |
|---|---|---|---|
| Instagram | META_APP_ID, META_APP_SECRET, META_REDIRECT_URI | pages_show_list, pages_read_engagement, instagram_basic, instagram_content_publish, instagram_manage_insights, instagram_manage_comments | [Meta](https://developers.facebook.com/docs/graph-api/reference/user/accounts/), Página vinculada a perfil profissional, revisar acesso avançado; selecionar conta e ler insights |
| Facebook | META_APP_ID, META_APP_SECRET, META_REDIRECT_URI | pages_show_list, pages_read_engagement, pages_manage_posts, pages_manage_engagement | Revisão das permissões e tarefas de Página, validar escolha entre Páginas e leitura |
| TikTok | TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_REDIRECT_URI | user.info.basic, video.list, video.publish | [Login Kit](https://developers.tiktok.com/docs/en/login-kit-web), revisar publicação separadamente; perfil e lista de vídeos |
| YouTube | GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI | https://www.googleapis.com/auth/youtube.readonly | [OAuth web](https://developers.google.com/youtube/reporting/guides/authorization), tela de consentimento e revisão, testar PKCE e canal; somente leitura |
| LinkedIn | LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET, LINKEDIN_REDIRECT_URI | openid, profile, email, w_member_social | [Produtos](https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access), OIDC e autorização de compartilhamento; testar membro, não presumir organização |
| Threads | THREADS_APP_ID, THREADS_APP_SECRET, THREADS_REDIRECT_URI | threads_basic, threads_content_publish, threads_manage_insights, threads_read_replies, threads_manage_replies | Produto Threads, papéis de teste e revisão por permissão; validar leitura de respostas |
| Pinterest | PINTEREST_APP_ID, PINTEREST_APP_SECRET, PINTEREST_REDIRECT_URI | user_accounts:read, boards:read, pins:read, pins:write | [App](https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/), revisar nível de acesso; testar pastas e pins, sem revoke no adaptador |
| X | X_CLIENT_ID, X_CLIENT_SECRET, X_REDIRECT_URI | tweet.read, tweet.write, users.read, offline.access | [OAuth](https://docs.x.com/fundamentals/authentication/oauth-2-0/user-access-token), app web com acesso de usuário; confirmar plano, PKCE e renovação |

## Evidências e critérios de liberação

- CONCLUÍDO E VALIDADO localmente: CLICKO_TEST_CONCURRENCY=1 npm test, execução final sem build paralelo: 290/290 + 5/5 = 295/295, zero falhas e zero ignorados. Não equivale a teste de carga.

- npm run lint (tsc --noEmit) passou. A falha intermitente de conversa foi localizada no envio de PNG, CSV, TXT e PDF juntos: binaryInputs esperava uma imagem e registrou zero. Reproduzir com carga concorrente de compilação e medir tempo do worker antes de homologar; limite de 15 segundos e asserções preservados.

- Base: 293 testes reproduzidos (288 + 5). Duas verificações novas em server/security/delivery.test.ts. Em execuções intermediárias ocorreram falhas distintas na integração de conversa KLIC sob carga e em profileAvatar (ECONNRESET). O teste de avatar agora usa conexões independentes para não reutilizar sockets ociosos durante spawnSync; passou isolado, sem retirar asserções. Não foi comprovada a causa da intermitência da KLIC.
- Build npm run build: passou, inclusive esbuild do migrador, separação dist/web e hash CSP. node dist/migrate-identity.js sem flags recusou alterações. git diff --check sem erro.
- NODE_ENV=test, node --import tsx scripts/qa-identity-browser.mjs: Chrome local com HTTP e cookies reais, armazenamento de teste em arquivo, não proxy público. Cadastro, login, duas contas, várias sessões, troca e negação de workspace, revisão conflitante, persistência após reinício, logout, revogação, convite antigo inválido, senha errada negada, aceite válido e tentativa de reuso negada. Não equivale a teste visual de todos os formulários.
- NODE_ENV=test, node --import tsx scripts/qa-staging-layout.mjs: 39/39 no Chrome (13 rotas públicas, 320/768/1440 px); rota, título, overflow e erros de script. Não cobre painéis privados.
- backend: pytest -p no:cacheprovider -o addopts= -q tests/test_studio_identity_library.py: 12 passaram, três avisos, SQLite isolado. Não contar os ensaios independentes junto com npm test.
- Próxima ordem: conferir origem da versão remota, validar imagem e restaurar bases e volumes isolados, medir desempenho do escritor, verificar remetente e caixa controlada, confirmar origin HTTPS e ponte, só então preparar pacote. Publicar apenas com autorização futura; repetir provas externas e oito jornadas OAuth independentes antes de liberar.

# Homologação pública 02 — 25/12/2026

**PARCIAL. Não liberar.** Nenhum deploy, mudança de vínculo, credencial externa, banco público, postagem ou cobrança. As evidências locais não certificam o site.

## 1–2. Fontes e diferenças

**CONCLUÍDO — fonte de continuidade:** clickosolutions/Clicko-Studios, main 4916a08fd27a026d0295b2fd3a4182254080a103, versão 0.23.0. HEAD remoto conferido via SSH. Integração em clone independente, sem upstream de publicação. A main preserva, entre outros, 07cfc52 (IDs de workspace gerados no servidor e proteção de login), 640adef (Motion) e 04e2a37 (cofres).

**CONCLUÍDO — comparação Git local:** base comum 30d115a39ca7e30e76a5d4565983f53caca1a5b6. São 155 exclusivos oficiais contra e0d5cfe e 858f194ffcf05aac926d8db3a6af402267b83a90 de codex/klic-atualizacao-20260823. A direção oficial → local, sem detectar renomes, dá 5.019 adições, 4.700 remoções e 239 modificações; no recorte server/src/scripts, 124/245/118. São diferenças, não ações de cópia ou exclusão. Reproduzir: git diff --no-renames --name-status 4916a08 local/klic. O original continua com 121 modificações e 99 não rastreados, fora desses números. Nenhum reset. A árvore local inclui serviços de operações, segurança, preferências, sessões e navegação ausentes ou incompatíveis na oficial.

**PARCIAL — publicação:** Vercel vexel2/clicko-studios, dpl_34nYRo7VMmpYp1y8ySczpvqosA7r, metadados vexel-bot/clicko-studios main 96f25ef67c6de29a9c3d85c319740def6dfeb5cb, bundle /assets/index-DvcuZxAZ.js. O Git não forneceu o repositório com a autenticação disponível e o endpoint de árvore da Vercel respondeu 404. Não é evidência de exclusão. **BLOQUEADO** comparar arquivos, commits exclusivos ou reproduzir o bundle dessa terceira origem até acesso de leitura ou snapshot verificável. Não substituir o vínculo.

## 3–7. Reconciliação

**CONCLUÍDO — branch local integracao/homologacao-02** a partir da main. Pacote clicko-homologacao.patch da cópia anterior: SHA256 04975C53A61C29FC54E29CB37A4837B7576E70C8EC6CA5AEBB6EA67E7D7BDD44, compatível com o original via git apply --check, não diretamente com a oficial. Não equivale a assinatura. Sete caminhos exigiram reconciliação direta: package.json, vercel.json, server/integrations.ts e os quatro scripts qa-identity-browser, qa-postgres, qa-public-layout e stage-auth-vercel. Resultado por arquivo:

| Caminhos do pacote | Decisão |
|---|---|
| package.json | CONCLUÍDO: conservados versão, dependências, comandos e testes oficiais. Adicionados check:public e testes de origens. |
| vercel.json | PARCIAL: páginas existentes e /library/identities; sem simular rotas locais ausentes. Apenas o empacotador adiciona o proxy. |
| server/integrations.ts, server/integrations.test.ts, src/components/ConnectedAccountsView.tsx | CONCLUÍDO localmente: seleção por fragmento removido no cliente e X-Clicko-Selection em /api/integrations/oauth/selections; teste de isolamento e consumo único, erro sanitizado, validação de retorno. Exige implantação coordenada e reinício de seleções em trânsito. |
| deploy/homologacao.json, scripts/public-origins.mjs, scripts/public-origins.test.mjs | CONCLUÍDO: configuração central e verificação usando TAB_PATHS real. |
| scripts/check-public.mjs | CONCLUÍDO: preserva os 38 probes anteriores e acrescenta dois. Não exige divulgação pública do driver. |
| scripts/qa-public-layout.mjs, scripts/qa-staging-layout.mjs | CONCLUÍDO: Chrome local em porta efêmera, rotas estáticas do build e governança Express. |
| scripts/qa-identity-browser.mjs | PARCIAL: exercita duas sessões e isolamento com IDs gerados no servidor. Preferências revisionadas, revogação e convites da outra árvore não são equivalentes; preservar testes originais na base anterior. |
| scripts/qa-postgres.mjs | PARCIAL: laboratório reaproveitado para migrações, estado social, dump e restauração. Não certifica identidade PostgreSQL ou fila da outra árvore. |
| scripts/stage-auth-vercel.mjs | AGUARDANDO CONFIGURAÇÃO EXTERNA: valida saúde, readiness, 401 privados, no-store e origem separada. Sem pacote positivo. |

Adicionais: vite.config.ts e server.ts separam dist/web dos bundles Node e mapas; scripts/verify-build.mjs verifica a fronteira. server/governance.ts compara a origem de produção com PUBLIC_APP_URL, não Host interno. server/production.ts e server/stagingBoundary.test.ts: bloqueios de Vercel no Express, bypass, origem e interferência de SSL via DSN. scripts/migrate-social.mjs passou de 001 apenas a 001–004; scripts/qa-social-store.mjs verifica persistência e consumo concorrente.

**PARCIAL — conflitos preservados:** nenhum arquivo não mesclado na nova branch. A integração antiga permanece separada com 17 conflitos: README.md, CHANGELOG.md; timeline_ffmpeg.py, craft_agent.py, craft_direction.py, craft_history.py, craft_review.py, openrouter_media.py, timeline_editor.py; test_craft_agent.py, test_craft_review.py; ClickoStudioView.tsx, CraftStudio.tsx, LocalProductionStudio.tsx, CanonicalVideoEditor.tsx, VideoStudio.tsx e requirements-matting.txt. Não foram resolvidos nem transportados. Sem mudanças em Studios, workers de mídia ou cobrança. Não portar em bloco governança, server.ts, App.tsx e dependências locais: combinam contratos de autenticação distintos e código congelado.

## 8. Testes e regressão

**CONCLUÍDO localmente** — Windows, Node 24, npm ci --ignore-scripts, npm run lint (tsc --noEmit, sem lint independente), npm run build, node scripts/verify-build.mjs e git diff --check aprovados. npm test final: 288 + 5 = 293 aprovados, 0 falhas, 0 ignorados. NODE_ENV=test e node --import tsx scripts/qa-staging-layout.mjs: 12 páginas × 320/768/1440 px = 36 aprovações. qa-identity-browser.mjs: login em contextos independentes, recusa entre contas, troca de perfil, reinício e logout. node scripts/qa-postgres.mjs com binários PG18 no PATH: duas aplicações de 001–004, estado OAuth após reconexão, apenas um consumidor simultâneo, pg_dump e pg_restore em outra base descartável com quatro registros de migração. Sem TLS nesse ensaio em loopback; não testa tokens de usuários reais. Empacotador sem API rejeitado com PUBLIC_HTTPS_ORIGIN_REQUIRED.

**BLOQUEADO público:** npm run check:public: 1/40 (raiz), 39 HTTP 404. Os mesmos 37 erros anteriores mais /library/identities e /api/governance/workspace. Resultado não melhorou no domínio, como esperado sem deploy. Os 326 testes Node/configuração, 23 da Biblioteca e três jornadas da missão anterior não correspondem à mesma árvore; não somar nem inferir cobertura idêntica. Não repetidos os testes da outra base que dependem de contratos ausentes ou dos módulos congelados. npm audit --omit=dev: 9 alertas (5 altos, 4 moderados): body-parser, exceljs, express, mammoth, protobufjs, qs, semver, unzipper, ws. Tratar em atualização segregada com regressão dos consumidores antes de liberar.

## 9–11. Arquitetura e persistência — PARCIAL

Recomendo usar a imagem Docker existente numa instância Linux persistente de homologação, um processo Express, /app/.clicko-data em volume privado cifrado, proxy TLS confiável único, PostgreSQL gerenciado com certificados verificados e serviços auxiliares em rede privada. Não expor a porta Node diretamente; restringir a entrada no proxy e limitar requisições. Sem réplicas concorrentes enquanto governança e KLIC dependem de memória e arquivos. Não duplicar timers do processo; manter worker de anexos, separar workers duráveis apenas com leases e idempotência. Ponte da Biblioteca privada e armazenamento persistente separado para arquivos, metadados e referências por workspace. Não reutilizar pastas DEV.

Alternativas: [Railway com volume](https://docs.railway.com/volumes) reduz administração, mas estimar [consumo e plano](https://docs.railway.com/pricing/plans) de cada processo, volume e banco. [Render Free](https://render.com/docs/free) somente para avaliações descartáveis, não como serviço permanente. VPS pequena com backup externo pode reduzir custo se houver administração, atualização e monitoração próprias. Não foi contratada infraestrutura.

PostgreSQL: criar base exclusiva sem dados reais, credenciais segregadas, TLS verificado, backup antes de migrar. Aplicar npm run migrate:social (001 conexões, 002 snapshots, 003 unicidade de conexão, 004 agendamento). Duplicidades devem bloquear 003; revisar sem apagar. A inicialização ainda executa DDL social e do Radar; validar privilégios antes de restringir a role de execução. Não executar como superusuário. Governança/identidade continuam em arquivo na oficial. Integrar separadamente server/security/identity.ts, governance.v1.sql, fila de e-mail, preferências e server/operations da cópia local, preservando proteção de IDs e throttling oficiais. Criar somente identidade vazia em base segregada. Não configurar AUTH_DATABASE_URL como se já fosse usada. KLIC: persistir arquivo e conversas com as mesmas chaves sob controle separado.

Plano operacional, não agendado: backups diários cifrados do PostgreSQL, snapshot consistente do volume com escritor pausado e versão de objetos da Biblioteca; guardar fora do host por 30 dias, chaves separadas. Restaurar mensalmente em ambiente segregado sem egress e workers desligados, conferir versões, vínculos, contagens e checksums, testar login, negação cruzada e leitura de arquivo antes de qualquer promoção. O teste de dump não certifica restauração dos volumes.

## 12–14. Configuração — AGUARDANDO CONFIGURAÇÃO EXTERNA

- Frontend: https://clicko-studios.vercel.app. PUBLIC_APP_URL sem barra final. CLICKO_API_ORIGIN ausente até definição do backend independente HTTPS. Usar no preparador, não em VITE_*. Não criar API fictícia. A [reescrita externa](https://vercel.com/docs/rewrites) envia /api/:path* ao Express, mantém mesma origem no navegador. Testar callback, preservação de Origin, Set-Cookie Secure/HttpOnly/SameSite=Strict, vínculo OAuth Lax, CSP com hash, ausência de cache, 401 e 404 JSON no proxy real. Não abrir CORS. A configuração de raiz sozinha não inclui proxy/CSP calculada. Rever CSP do Express caso sirva HTML diretamente.
- Backend: NODE_ENV=production, PUBLIC_APP_URL, PORT, CLICKO_GOVERNANCE_DATA_FILE, CLICKO_KLIC_DATA_FILE, CLICKO_CONVERSATIONS_DIR no volume, SOCIAL_STORAGE_DRIVER=postgres, SOCIAL_DATABASE_URL sem parâmetros SSL, SOCIAL_DATABASE_SSL=require, SOCIAL_TOKEN_ENCRYPTION_KEY e opcional SOCIAL_TOKEN_ENCRYPTION_PREVIOUS_KEYS. CLICKO_STUDIOS_ORIGIN e CLICKO_STUDIOS_BRIDGE_SECRET para a ponte existente; GEMINI_API_KEY ou Vertex e KLIC_CHAT_MODEL no servidor. Desativar atalhos DEV. AUTH_EMAIL_VERIFICATION_REQUIRED só com entrega verificada; a oficial indica deliveryConfigured:false. Bloquear abertura até funcionar. Não copiar segredos da máquina.
- Para cada linha: criar aplicativo de teste ou validar o existente, definir a variável de retorno indicada e cadastrar no painel exatamente https://clicko-studios.vercel.app/api/integrations/oauth/callback. Escopos padrão extraídos de server/integrations/providers, não confirmação de aprovação ou disponibilidade atual. Conferir política, exclusão, permissões, usuários de teste e aprovação na conta do provedor.

| Rede | Variáveis | Escopos solicitados |
|---|---|---|
| Instagram | META_APP_ID, META_APP_SECRET, META_REDIRECT_URI | pages_show_list, pages_read_engagement, instagram_basic, instagram_content_publish, instagram_manage_insights, instagram_manage_comments |
| Facebook | mesmas META | pages_show_list, pages_read_engagement, pages_manage_posts, pages_manage_engagement |
| TikTok | TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_REDIRECT_URI | user.info.basic, video.list, video.publish |
| YouTube | GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI | https://www.googleapis.com/auth/youtube.readonly |
| LinkedIn | LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET, LINKEDIN_REDIRECT_URI | openid, profile, email, w_member_social |
| Threads | THREADS_APP_ID, THREADS_APP_SECRET, THREADS_REDIRECT_URI | threads_basic, threads_content_publish, threads_manage_insights, threads_read_replies, threads_manage_replies |
| Pinterest | PINTEREST_APP_ID, PINTEREST_APP_SECRET, PINTEREST_REDIRECT_URI | user_accounts:read, boards:read, pins:read, pins:write |
| X | X_CLIENT_ID, X_CLIENT_SECRET, X_REDIRECT_URI | tweet.read, tweet.write, users.read, offline.access |

Overrides: META_GRAPH_VERSION, LINKEDIN_API_VERSION, LINKEDIN_SCOPES, THREADS_GRAPH_VERSION, THREADS_SCOPES, PINTEREST_SCOPES e X_SCOPES. PKCE nos adaptadores YouTube e X. Meta não possui refresh automático e Pinterest não declara revoke no adaptador. Testar expiração, cancelamento, revogação e persistência somente após consentimento. Não registrar query do callback, Location, cookies ou X-Clicko-Selection.

## 15. Ordem de liberação — BLOQUEADO

Obter leitura do SHA Vercel, reconciliar módulos ausentes e segurança sem tocar nas áreas congeladas, tratar dependências, validar e-mail e restauração, selecionar host e origem, testar backend direto e só então preparar pacote. Após autorização separada, conferir vínculo e publicar em homologação; repetir provas públicas, negativas, dois dispositivos, Biblioteca e OAuth real de cada provedor. Não liberar por contagem de testes locais.

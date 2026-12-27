# Estabilização 04

## A. Concluído localmente

- Biblioteca: galeria em LibraryView, grade/lista, pastas hierárquicas, pesquisa, filtros, etiquetas, edição de metadados, seleção, ações em lote, prévia, lixeira, restauração e exclusão definitiva. Acervo local e modelos preservados separadamente. Reenvio em memória (20 MB por arquivo), não retomada por partes. Projetos identificados a partir dos materiais autorizados, não um cadastro unificado. Express autentica e encaminha a FastAPI pela ponte privada; alterações compartilhadas limitadas ao catálogo. Três tabelas adicionais, revisões 0028/0029 e junção 0030 com a trilha de delivery, sem migração de objetos existentes.
- KLIC: carregamento sob demanda dos parsers, encerramento do worker, prazo de voz de 25 s incluindo o corpo da resposta, interrupção sem nova fala automática, tratamento de microfone e sessão antiga. Mantidos modelos e fallback existentes.
- Calendário/social: rejeição de datas inválidas e sem fuso, conferência de vínculo do cliente na execução, retorno sem ID tratado como indeterminado. Automações: espera inteira de 1 a 525600 minutos e tipos válidos também na edição manual.
- Infra: configuração de identidade separada, restrição de papel de migração, readiness, validação da entrega quando habilitada, restauração de identidade adicionada ao ensaio PostgreSQL. Exemplo de ambiente sem chaves. deploy/railway-api.toml é opção para Express persistente (Dockerfile, uma réplica, /api/ready); ver [referência Railway](https://docs.railway.com/config-as-code/reference). Não provisiona bancos, ponte privada, worker ou armazenamento.

## B. Evidências

- Final: npm run lint (tsc --noEmit), npm run build com verificação de dist/web e hash CSP aprovados. CLICKO_TEST_CONCURRENCY=1 npm test: 303 + 5 aprovados, zero falhas. NODE_ENV=test node --import tsx scripts/qa-identity-browser.mjs: Chrome, isolamento, sessões, reinício, logout. Mesmo comando com qa-staging-layout.mjs: 13 rotas × 320/768/1440 px, 39/39 locais, não a Vercel.
- node --import tsx scripts/qa-klic-batch.mjs após build: 3 lotes dev (5113/5088/5702 ms), 3 compilados (3186/3543/3187 ms). PNG, CSV, TXT e PDF simultâneos, checagem de conteúdo, sem LLM. Antes: heap esgotado no worker compilado (134), timeout com Chrome concorrente e uma saída sem diagnóstico. Após carregamento CJS sob demanda e separação do loader, duas séries isoladas completas passaram. Limite 128 MB e 15 s mantido; não prova estabilidade sob saturação.
- alembic heads: 0030_merge_library_delivery único; upgrade head em SQLite em memória aprovado.

- Antes das mudanças: npm test 295/295. npm audit e npm audit --omit=dev: 0 vulnerabilidades reportadas.
- backend: pytest do gerenciamento e isolamento da Biblioteca, 18 aprovados, 3 avisos. Corrigidos conflito de nomes e fixture que usava uma rota desativada. Com CLICKO_LIBRARY_CHROME=1, pytest tests/test_library_browser.py: 1 aprovado, 5 avisos. Chrome com Express, ponte assinada e FastAPI locais, SQLite temporário: conta sem licença recebe 402; contas de teste habilitadas, upload/download SHA-256 e 404 cruzado. Não equivale a percorrer cada controle da galeria.
- node scripts/qa-postgres.mjs: PostgreSQL 18 descartável, migrações sociais 001–005 repetidas, concorrência, OAuth de uso único, tokens cifrados, outbox e falhas simuladas, dump e restauração em bases separadas (incluindo conta, sessão e revisão de identidade). Não é backup de usuários reais.
- node scripts/check-public.mjs: 1/40, somente raiz, bundle index-DvcuZxAZ.js; 30 HTML e 9 API retornaram 404, sem erro de transporte. O vercel.json local prevê rewrites de SPA; falta demonstrar sua aplicação pública e o proxy para Express. Não basta reescrever APIs para HTML.

## C. Dependências do proprietário

- Autorizar a publicação da integração após revisão, confirmar no painel Vercel o repositório/branch corretos e disponibilizar hospedagem persistente com TLS, bancos distintos, volumes privados e secrets no provedor. Bloqueia validação pública, não exige compra de domínio agora.
- Configurar remetente validado e segredo no serviço de e-mail e autorizar ensaio controlado. Bloqueia confirmação obrigatória e recuperação externa; não ativadas aqui.
- Nos consoles Meta (Instagram/Facebook), TikTok, Google (YouTube), LinkedIn, Threads, Pinterest e X: validar aplicativo, callback HTTPS e escopos conforme [[Homologação pública 03]], contas de teste e consentimento. Bloqueia cada rede. Não enviar segredos por chat. Permissão de microfone e acesso aos provedores necessários para voz e IA reais; bloqueiam apenas esses ensaios.

## D. Pendências técnicas

Com CLICKO_QA_PYTHON apontando para o Python do backend, node scripts/qa-postgres.mjs ensaia também as duas origens Alembic em bancos efêmeros. PostgreSQL 18 local sem pgvector: 0001_initial falhou em CREATE EXTENSION vector, antes das trilhas. O teste agora acusa MEDIA_MIGRATIONS_REQUIRE_PGVECTOR explicitamente, após as duas restaurações. Repetir em ambiente com extensão instalada; SQLite não substitui esse teste.

Publicação social, atualização de tokens e retorno externo: 0/8 homologados. Automação persistente, recorrência, histórico e reprocessamento não comprovados: editor salva localmente; o executor do checkout alternativo depende de contratos de operações e permissões ausentes nesta base. Não transplantar sem reconciliar. Analytics/Radar, equipe, clientes, aprovações, projetos e notificações precisam de validação com dados autorizados e serviços reais; não há equivalência comprovada com local/klic. KLIC: áudio físico, modelos, custos e contexto entre dispositivos não homologados. Biblioteca: validar migrações em cópia PostgreSQL do serviço de mídia, falha após commit na remoção física (risco de objeto órfão), retomada depois de fechar o navegador e operações visuais em lote. Docker e infraestrutura externa não validados.

## E. Estado final

NÃO PRONTO — BLOQUEIOS TÉCNICOS. Branch local integracao/homologacao-02; base limpa cab523af8b7be8e28dc7e987cab401e6b5d66c65, dois commits sobre main 4916a08fd27a026d0295b2fd3a4182254080a103 confirmada por ls-remote; local/klic tinha dois exclusivos contra 157. Bundle pre-missao4-cab523a verificado fora do repositório. Commit e inventário: git log -1 --name-status -- "Clicko - Desenvolvimento/01 Produto/Estabilização 04.md". Sem push. Ver [[Homologação pública 02]] e [[Homologação pública 03]]. Vercel dpl_34nYRo7VMmpYp1y8ySczpvqosA7r READY; 96f25ef67c6de29a9c3d85c319740def6dfeb5cb é referência anterior desse deployment, não reconfirmada pelo inspect atual. Sem deploy, alteração de domínio/DNS, pagamentos, geração, edição ou Motion. Nenhum envio externo de mensagens ou publicações.

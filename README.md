<div align="center">

<img src="public/clicko-ai-studios-logo-stacked.png" alt="Clicko AI Studios" width="420" />

### Estúdios de imagem, vídeo e publicidade com IA, governança comercial e execução local

<!-- version-badge:start -->
[![Versão](https://img.shields.io/badge/vers%C3%A3o-0.23.28-FF5C5C?style=for-the-badge)](CHANGELOG.md)
<!-- version-badge:end -->

![Node](https://img.shields.io/badge/Node-22-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?style=flat-square&logo=express&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.11-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.129-009688?style=flat-square&logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pgvector-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-Celery-DC382D?style=flat-square&logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-pronto-2496ED?style=flat-square&logo=docker&logoColor=white)
![FFmpeg](https://img.shields.io/badge/FFmpeg-m%C3%ADdia-007808?style=flat-square&logo=ffmpeg&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-E2E-2EAD33?style=flat-square&logo=playwright&logoColor=white)

</div>

---

## Novidades (Devlog)

Cada commit novo na `main` vira um dropdown com **autor**, versão, tipo, link do commit e arquivos alterados. Clique para abrir. Os 15 mais recentes ficam aqui; o histórico completo por versão está no [CHANGELOG](CHANGELOG.md). Este bloco é regenerado pelo workflow, não edite à mão.

<!-- devlog:start -->
<details>
<summary><b>v0.23.28</b> · 01/01/2027 · Alteração: Preserva API autenticada do Render nas publicações da Vercel e verifica rotas — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`564bf2ec9`](https://github.com/clickosolutions/Clicko-Studios/commit/564bf2ec9489a8430e0d716f21a44a1edbeece1a)
- **Versão:** `0.23.28` (antes `0.23.27`)
- **Tipo:** Alteração

**Arquivos (3)**

- alterado: `.github/workflows/ci.yml`
- alterado: `scripts/check-clicko-preview.mjs`
- alterado: `scripts/stage-auth-vercel.mjs`

</details>

<details>
<summary><b>v0.23.27</b> · 01/01/2027 · Alteração: Ativa Free completo, suspende vendas e integra avanços de calendário, KLIC e voz — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`58c3b1180`](https://github.com/clickosolutions/Clicko-Studios/commit/58c3b1180017bf705efb59dffe0caf060fe88239)
- **Versão:** `0.23.27` (antes `0.23.26`)
- **Tipo:** Alteração

**Arquivos (64)**

- alterado: `Clicko - Desenvolvimento/01 Produto/Mapa do produto.md`
- alterado: `Clicko - Desenvolvimento/02 Planejamento/Roadmap.md`
- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`
- adicionado: `backend/app/plan_policy.py`
- alterado: `backend/app/routers/auth.py`
- alterado: `backend/app/routers/workspace_features.py`
- alterado: `backend/app/routers/workspaces.py`
- alterado: `backend/tests/test_local_agents.py`
- alterado: `backend/tests/test_workspace_features.py`
- alterado: `docs/calendario-redes-homologacao.md`
- adicionado: `docs/klic-local.md`
- alterado: `package.json`
- adicionado: `scripts/check-klic-local.ts`
- adicionado: `scripts/check-social-pilot.mjs`
- adicionado: `scripts/check-social-pilot.test.mjs`
- adicionado: `scripts/klic-local.mjs`
- adicionado: `scripts/klic-voice.py`
- alterado: `server.ts`
- alterado: `server/billing.test.ts`
- alterado: `server/governance.test.ts`
- alterado: `server/governance.ts`
- alterado: `server/integrations.test.ts`
- alterado: `server/integrations.ts`
- adicionado: `server/integrations/postMetrics.ts`
- alterado: `server/integrations/types.ts`
- alterado: `server/klic/adapters.ts`
- adicionado: `server/klic/connectionAnswer.test.ts`
- adicionado: `server/klic/connectionAnswer.ts`
- alterado: `server/klic/context.ts`
- alterado: `server/klic/conversationRouter.ts`
- adicionado: `server/klic/localChat.test.ts`
- adicionado: `server/klic/localChat.ts`
- alterado: `server/klic/localProduction.test.ts`
- alterado: `server/klic/localProduction.ts`
- adicionado: `server/klic/operationalAnswer.test.ts`
- adicionado: `server/klic/operationalAnswer.ts`
- alterado: `server/klic/orchestrator.ts`
- alterado: `server/klic/providerErrors.ts`
- alterado: `server/klic/router.ts`
- adicionado: `server/klic/socialInsights.test.ts`
- … e mais 24 arquivos

</details>

<details>
<summary><b>v0.23.26</b> · 31/12/2026 · Alteração: Permit authenticated calendar and analytics reads in the public preview without enabling delivery — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`d6b8118cc`](https://github.com/clickosolutions/Clicko-Studios/commit/d6b8118ccbf6ad11181d83d8bc2882cbc39de54b)
- **Versão:** `0.23.26` (antes `0.23.25`)
- **Tipo:** Alteração

**Arquivos (3)**

- alterado: `server.ts`
- alterado: `server/production.test.ts`
- alterado: `server/production.ts`

</details>

<details>
<summary><b>v0.23.25</b> · 31/12/2026 · Alteração: Resolve private Library uploads for scheduled YouTube and X delivery — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`dbac6ef3f`](https://github.com/clickosolutions/Clicko-Studios/commit/dbac6ef3f58e6fc38e5b0467125bff28d879cb19)
- **Versão:** `0.23.25` (antes `0.23.24`)
- **Tipo:** Alteração

**Arquivos (13)**

- alterado: `docs/calendario-redes-homologacao.md`
- alterado: `server/governance.ts`
- alterado: `server/integrations.ts`
- alterado: `server/integrations/binaryMedia.test.ts`
- adicionado: `server/integrations/libraryMedia.ts`
- alterado: `server/integrations/providers/binaryMedia.ts`
- alterado: `server/integrations/providers/x.ts`
- alterado: `server/integrations/providers/youtube.ts`
- alterado: `server/integrations/scheduling.ts`
- alterado: `server/integrations/types.ts`
- alterado: `src/components/EditorialCalendarView.tsx`
- alterado: `src/operations/publicationRequest.ts`
- alterado: `src/types.ts`

</details>

<details>
<summary><b>v0.23.24</b> · 31/12/2026 · Alteração: Integrate scoped social analytics, calendar delivery checks and gated YouTube and X uploads — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`26ddf6fee`](https://github.com/clickosolutions/Clicko-Studios/commit/26ddf6fee27556b10b61697307104d3f5693594f)
- **Versão:** `0.23.24` (antes `0.23.23`)
- **Tipo:** Alteração

**Arquivos (29)**

- adicionado: `docs/calendario-redes-homologacao.md`
- alterado: `scripts/qa-social-store.mjs`
- alterado: `server/governance.ts`
- alterado: `server/integrations.test.ts`
- alterado: `server/integrations.ts`
- alterado: `server/integrations/analytics.ts`
- adicionado: `server/integrations/binaryMedia.test.ts`
- alterado: `server/integrations/postgresRepository.ts`
- adicionado: `server/integrations/providers/binaryMedia.ts`
- alterado: `server/integrations/providers/meta.ts`
- alterado: `server/integrations/providers/shared.ts`
- alterado: `server/integrations/providers/threads.ts`
- alterado: `server/integrations/providers/tiktok.ts`
- alterado: `server/integrations/providers/x.ts`
- alterado: `server/integrations/providers/youtube.ts`
- alterado: `server/integrations/publishing.ts`
- alterado: `server/integrations/repository.ts`
- alterado: `server/integrations/scheduling.ts`
- alterado: `server/integrations/types.ts`
- alterado: `src/analytics/analyticsModel.test.ts`
- alterado: `src/analytics/analyticsModel.ts`
- alterado: `src/analytics/providerSnapshot.ts`
- alterado: `src/analytics/useAnalyticsReport.ts`
- alterado: `src/components/AnalyticsIntelligenceView.tsx`
- alterado: `src/components/ConnectedAccountsView.tsx`
- alterado: `src/components/EditorialCalendarView.tsx`
- alterado: `src/operations/publicationRequest.test.ts`
- alterado: `src/operations/publicationRequest.ts`
- alterado: `src/types.ts`

</details>

<details>
<summary><b>v0.23.23</b> · 31/12/2026 · Alteração: Suspend Pinterest alongside LinkedIn and hide paused networks from customer surfaces — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`679cfc38e`](https://github.com/clickosolutions/Clicko-Studios/commit/679cfc38ee0f48ecdb7b30938a8f53f0139ce586)
- **Versão:** `0.23.23` (antes `0.23.22`)
- **Tipo:** Alteração

**Arquivos (17)**

- alterado: `scripts/stage-auth-vercel.mjs`
- alterado: `server.ts`
- alterado: `server/integrations.test.ts`
- alterado: `server/integrations/types.ts`
- alterado: `server/klic/actions.ts`
- alterado: `server/production.ts`
- alterado: `server/radar.ts`
- alterado: `src/analytics/analyticsModel.ts`
- alterado: `src/components/ConnectedAccountsView.tsx`
- alterado: `src/components/CreationStudioView.tsx`
- alterado: `src/components/KlicRadarSection.tsx`
- alterado: `src/components/PublicComplianceView.tsx`
- alterado: `src/components/PublishedHistory.tsx`
- alterado: `src/components/SpotlightModal.tsx`
- alterado: `src/data/supportContent.ts`
- alterado: `src/operations/socialConnections.test.ts`
- alterado: `src/operations/socialConnections.ts`

</details>

<details>
<summary><b>v0.23.22</b> · 31/12/2026 · Alteração: Initialize governance for standalone Threads callback tests — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`b31a2ff6a`](https://github.com/clickosolutions/Clicko-Studios/commit/b31a2ff6a196c90f686efbb7c6e075d973bf3444)
- **Versão:** `0.23.22` (antes `0.23.21`)
- **Tipo:** Alteração

**Arquivos (1)**

- alterado: `server/integrations.test.ts`

</details>

<details>
<summary><b>v0.23.21</b> · 31/12/2026 · Alteração: Verify Threads basic connections via profile and identify callback failures by stage — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`5600526a5`](https://github.com/clickosolutions/Clicko-Studios/commit/5600526a5072bf9e31d739c20bf8c1406108a12c)
- **Versão:** `0.23.21` (antes `0.23.20`)
- **Tipo:** Alteração

**Arquivos (3)**

- alterado: `server/integrations.test.ts`
- alterado: `server/integrations.ts`
- alterado: `server/integrations/types.ts`

</details>

<details>
<summary><b>v0.23.20</b> · 30/12/2026 · Alteração: Gate Threads preview connections on dedicated credentials and request basic access only — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`99fc7866f`](https://github.com/clickosolutions/Clicko-Studios/commit/99fc7866faa3dc402686f8d2f3784c03bbe803a5)
- **Versão:** `0.23.20` (antes `0.23.19`)
- **Tipo:** Alteração

**Arquivos (7)**

- alterado: `Clicko - Desenvolvimento/01 Produto/Mapa do produto.md`
- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`
- alterado: `server/integrations.test.ts`
- alterado: `server/integrations.ts`
- alterado: `server/integrations/providers/threads.ts`
- alterado: `server/production.test.ts`
- alterado: `server/production.ts`

</details>

<details>
<summary><b>v0.23.19</b> · 30/12/2026 · Alteração: Suspend LinkedIn across Clicko while preserving stored accounts and scheduled jobs — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`a8d95985b`](https://github.com/clickosolutions/Clicko-Studios/commit/a8d95985b874a5f0d7f48661f214e8a2c63a8931)
- **Versão:** `0.23.19` (antes `0.23.18`)
- **Tipo:** Alteração

**Arquivos (31)**

- alterado: `.env.example`
- alterado: `Clicko - Desenvolvimento/01 Produto/Mapa do produto.md`
- alterado: `Clicko - Desenvolvimento/02 Planejamento/Roadmap.md`
- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`
- alterado: `scripts/configure-social-env.mjs`
- alterado: `scripts/import-social-credential-from-clipboard.ps1`
- alterado: `scripts/import-social-credential-local.mjs`
- alterado: `server.ts`
- alterado: `server/governance.ts`
- alterado: `server/integrations.test.ts`
- alterado: `server/integrations.ts`
- alterado: `server/integrations/postgresRepository.ts`
- alterado: `server/integrations/providers/linkedin.ts`
- alterado: `server/integrations/providers/registry.ts`
- alterado: `server/integrations/repository.ts`
- alterado: `server/integrations/types.ts`
- alterado: `server/klic/actions.ts`
- alterado: `server/production.test.ts`
- alterado: `server/production.ts`
- alterado: `server/radar.ts`
- alterado: `src/analytics/analyticsDemo.ts`
- alterado: `src/components/ConnectedAccountsView.tsx`
- alterado: `src/components/CreationStudioView.tsx`
- alterado: `src/components/EditorialCalendarView.tsx`
- alterado: `src/components/KlicRadarSection.tsx`
- alterado: `src/components/PublicComplianceView.tsx`
- alterado: `src/components/SpotlightModal.tsx`
- alterado: `src/components/StrategyView.tsx`
- alterado: `src/context/OperationsContext.tsx`
- alterado: `src/data/mockData.ts`
- alterado: `src/data/supportContent.ts`

</details>

<details>
<summary><b>v0.23.18</b> · 30/12/2026 · Alteração: Remove Evolution shortcut from expanded and compact sidebar — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`b49962c33`](https://github.com/clickosolutions/Clicko-Studios/commit/b49962c33f3962bfdd059908371eff4639f01661)
- **Versão:** `0.23.18` (antes `0.23.17`)
- **Tipo:** Alteração

**Arquivos (1)**

- alterado: `src/components/Sidebar.tsx`

</details>

<details>
<summary><b>v0.23.17</b> · 30/12/2026 · Alteração: Enable read-only X OAuth with PKCE in the connections preview and free plan — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`310a134d9`](https://github.com/clickosolutions/Clicko-Studios/commit/310a134d99c20f35d7ffe774dbaceb157bf0a360)
- **Versão:** `0.23.17` (antes `0.23.16`)
- **Tipo:** Alteração

**Arquivos (5)**

- alterado: `server/integrations.test.ts`
- alterado: `server/integrations.ts`
- alterado: `server/integrations/providers/x.ts`
- alterado: `server/production.test.ts`
- alterado: `server/production.ts`

</details>

<details>
<summary><b>v0.23.16</b> · 30/12/2026 · Alteração: Consolidate shared helpers, streamline dashboard and analytics, and isolate the preview scheduler — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`f665b22d1`](https://github.com/clickosolutions/Clicko-Studios/commit/f665b22d10ee4f46ae01f082fd41a440c818c97e)
- **Versão:** `0.23.16` (antes `0.23.15`)
- **Tipo:** Alteração

**Arquivos (25)**

- alterado: `Clicko - Desenvolvimento/01 Produto/Mapa do produto.md`
- alterado: `Clicko - Desenvolvimento/02 Planejamento/Roadmap.md`
- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`
- alterado: `backend/app/routers/studios.py`
- alterado: `backend/app/services/studios/craft_blender.py`
- alterado: `backend/app/services/studios/material_effects.py`
- alterado: `backend/scripts/recompile_motion_canvas_plan.py`
- alterado: `scripts/run-audit-tests.cjs`
- alterado: `server/governance.ts`
- alterado: `server/integrations.test.ts`
- alterado: `server/integrations.ts`
- alterado: `server/integrations/providers/pinterest.ts`
- alterado: `server/integrations/providers/shared.ts`
- alterado: `server/integrations/providers/x.ts`
- alterado: `server/klic/router.ts`
- alterado: `server/klic/store.ts`
- alterado: `server/production.ts`
- adicionado: `server/security/cookies.ts`
- alterado: `src/analytics/analyticsWorkbench.ts`
- alterado: `src/analytics/useAnalyticsReport.ts`
- alterado: `src/components/EditorialCalendarView.tsx`
- alterado: `src/components/PublishedHistory.tsx`
- alterado: `src/components/dashboardOperationalModel.ts`
- alterado: `src/utils/calendarDates.ts`
- alterado: `workers/material-effects/matte.py`

</details>

<details>
<summary><b>v0.23.15</b> · 30/12/2026 · Alteração: Allow credential-gated Meta profile connections in read-only preview — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`fddabf3b7`](https://github.com/clickosolutions/Clicko-Studios/commit/fddabf3b74b4fede33aadb5a1ef04d6742ec48e2)
- **Versão:** `0.23.15` (antes `0.23.14`)
- **Tipo:** Alteração

**Arquivos (4)**

- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`
- alterado: `server/integrations.ts`
- alterado: `server/production.test.ts`
- alterado: `server/production.ts`

</details>

<details>
<summary><b>v0.23.14</b> · 30/12/2026 · Alteração: Accept TikTok v2 success envelopes during profile authorization and sync — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`912f0b09a`](https://github.com/clickosolutions/Clicko-Studios/commit/912f0b09a8caf6c6995a9329dd1239e1e972fd39)
- **Versão:** `0.23.14` (antes `0.23.13`)
- **Tipo:** Alteração

**Arquivos (3)**

- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`
- alterado: `server/integrations.test.ts`
- alterado: `server/integrations/http.ts`

</details>

Histórico completo por versão no [CHANGELOG](CHANGELOG.md).
<!-- devlog:end -->

> Contexto e evidências por entrega ficam no [devlog narrativo](Clicko%20-%20Desenvolvimento/03%20Hist%C3%B3rico/Devlog.md) do cofre.

---

## Visão geral

A **Clicko AI Studios** reúne estúdios de **imagem**, **vídeo** e **publicidade** em uma única aplicação. A KLIC, assistente global da Clicko, conversa com o usuário e aciona os fluxos de criação, edição e montagem.

- **Identidade e permissões** pertencem à sessão Clicko. O navegador nunca recebe chaves de provedores.
- **Montagem de vídeo.** O motor FFmpeg recebe os cortes, transições, legendas e a mixagem do plano de edição. O projeto entrega MP4 e sequência editável. Projetos Craft anteriores ficam disponíveis para consulta e download.
- **Execução local.** `npm run dev:local` usa um perfil isolado em loopback, com provedores pagos desabilitados no fluxo padrão. As avaliações pagas requerem configuração explícita. A direção Claude exige uma credencial no servidor, um espaço autorizado e um teto contabilizado antes da chamada. O teto padrão de avaliação é US$ 2 quando o operador habilita esse fluxo.
- **Revisão humana.** O Claude dirige a edição. A Clicko registra a proposta e executa a montagem solicitada no Estúdio.

## Stack e ferramentas

| Camada | Tecnologias | Detalhes |
| --- | --- | --- |
| **Frontend** | <img src="https://img.shields.io/badge/React-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React" /> <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" /> <img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite" /> <img src="https://img.shields.io/badge/Tailwind%20CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind%20CSS" /> | React 19, TypeScript 5.8, Vite 6, Tailwind CSS 4, lucide-react, react-markdown + remark-gfm |
| **BFF (Node)** | <img src="https://img.shields.io/badge/Node.js-5FA04E?style=flat-square&logo=nodejs&logoColor=white" alt="Node.js" /> <img src="https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white" alt="Express" /> | Express 4, `tsx`, `esbuild`, `openapi-fetch`, `pg`, `sharp`, `exceljs`, `mammoth`, `pdf-parse`, `fflate` |
| **Serviço de mídia e jobs** | <img src="https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python" /> <img src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" /> <img src="https://img.shields.io/badge/SQLAlchemy-D71F00?style=flat-square&logo=sqlalchemy&logoColor=white" alt="SQLAlchemy" /> <img src="https://img.shields.io/badge/Celery-37814A?style=flat-square&logo=celery&logoColor=white" alt="Celery" /> | Python 3.12, FastAPI, Uvicorn, SQLAlchemy 2, Alembic, Pydantic Settings, Celery, httpx, Pillow, boto3 |
| **Dados** | <img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" /> <img src="https://img.shields.io/badge/Redis-DC382D?style=flat-square&logo=redis&logoColor=white" alt="Redis" /> <img src="https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite" /> <img src="https://img.shields.io/badge/S3-569A31?style=flat-square&logo=amazons3&logoColor=white" alt="S3" /> | PostgreSQL com pgvector, Redis (filas Celery), SQLite no perfil DEV, armazenamento compatível com S3 |
| **IA, voz e mídia** | <img src="https://img.shields.io/badge/Gemini-8E75B2?style=flat-square&logo=googlegemini&logoColor=white" alt="Gemini" /> <img src="https://img.shields.io/badge/Cloud%20TTS-4285F4?style=flat-square&logo=googlecloud&logoColor=white" alt="Cloud%20TTS" /> <img src="https://img.shields.io/badge/FFmpeg-007808?style=flat-square&logo=ffmpeg&logoColor=white" alt="FFmpeg" /> | `@google/genai`, Google Cloud Text-to-Speech, conexões LLM configuráveis, motor de montagem Clicko com FFmpeg/FFprobe (H.264/AAC) |
| **Autenticação** | <img src="https://img.shields.io/badge/JWT-000000?style=flat-square&logo=jsonwebtokens&logoColor=white" alt="JWT" /> | PyJWT, bcrypt, ponte assinada Express para FastAPI |
| **Testes e qualidade** | <img src="https://img.shields.io/badge/Playwright-2EAD33?style=flat-square&logo=playwright&logoColor=white" alt="Playwright" /> <img src="https://img.shields.io/badge/pytest-0A9EDC?style=flat-square&logo=pytest&logoColor=white" alt="pytest" /> <img src="https://img.shields.io/badge/Ruff-D7FF64?style=flat-square&logo=ruff&logoColor=black" alt="Ruff" /> <img src="https://img.shields.io/badge/axe--core-663399?style=flat-square&logo=axe&logoColor=white" alt="axe--core" /> | Node test runner, Playwright, axe-core (acessibilidade), pytest, Ruff, `tsc --noEmit` |
| **Infra e documentação** | <img src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker" /> <img src="https://img.shields.io/badge/GitHub%20Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white" alt="GitHub%20Actions" /> <img src="https://img.shields.io/badge/Obsidian-7C3AED?style=flat-square&logo=obsidian&logoColor=white" alt="Obsidian" /> | Docker (multi-stage, Node 22 Alpine), GitHub Actions, cofre Obsidian *Clicko — Desenvolvimento* |

## Versionamento

O projeto segue [SemVer](https://semver.org/lang/pt-BR/) e [Conventional Commits](https://www.conventionalcommits.org/pt-br/). A versão é calculada **automaticamente** a cada push na `main` pelo workflow [Devlog e versão](.github/workflows/devlog.yml):

| Tipo do commit | Efeito na versão |
| --- | --- |
| `feat:` | sobe a **minor** (`0.1.0` → `0.2.0`) |
| `fix:` · `perf:` · `refactor:` · sem prefixo | sobe a **patch** (`0.1.0` → `0.1.1`) |
| `feat!:` ou rodapé `BREAKING CHANGE:` | sobe a **major** (a **minor** enquanto a versão for `0.x`) |
| `docs:` · `test:` · `ci:` · `chore:` · `style:` · `build:` | não altera a versão |

O workflow atualiza `package.json`, `package-lock.json`, este README e o [CHANGELOG](CHANGELOG.md), commita como `chore(release): vX.Y.Z [skip ci]` e cria a tag `vX.Y.Z`. Quando a versão não muda, o commit do bot é `docs(devlog): registra <sha> [skip ci]`. Exemplos de mensagem:

```text
feat(video): adiciona exportação de briefing para o Claude
fix(studios): corrige recuperação do projeto após reinício
feat(api)!: remove rota legada de edição de imagem
```

## Documentação

- [Estúdio de Vídeo](docs/studios/MONEYPRINTERTURBO.md) · [Acervo técnico e recuperação](docs/studios/archive/README.md)
- [Etapa 6](docs/plans/2026-12-04-etapa-6-limpeza-clicko.md)
- [Documentação central do sistema](docs/evolution/2026-10-29-documentacao-sistema.md) — áreas, arquitetura, fluxos, operação e pendências
- [Cofre Clicko — Desenvolvimento](Clicko%20-%20Desenvolvimento/00%20In%C3%ADcio.md) — mapa do produto, roadmap e devlog (abra como cofre no Obsidian)
- [Cofre Clicko — Segundo Cérebro](Clicko%20-%20Segundo%20C%C3%A9rebro/00%20In%C3%ADcio.md) — roteiro, direção audiovisual, som e aprendizados de produção
- [README histórico](docs/historico/README-anterior.md) — Motion Gemini experimental, revisão dos Studios, auditorias, Craft, governança financeira e relatórios de etapas anteriores
- [Regras de marca](CLICKO-BRAND.md) · [Autenticação](docs/AUTHENTICATION.md) · [Governança e persistência](docs/GOVERNANCE-PERSISTENCE.md)

Os dois cofres acompanham a branch `main`. Para ler no Obsidian, atualize o clone e abra cada pasta do repositório como um cofre separado. Para ler no navegador, use os links acima com uma conta que tenha acesso ao repositório. [Como manter os dois cofres](Clicko%20-%20Desenvolvimento/Como%20manter%20o%20cofre.md)

## Verificação do Estúdio

Com Node 22, Python 3.11, FFmpeg e ffprobe no caminho de execução, instale as dependências com `npm ci` e `python -m pip install -r backend/requirements-dev.txt`. Prepare também o ambiente local `.venv` com as dependências do backend usadas pela Clicko. Instale Chromium com `npx playwright install chromium`. Execute `npm run verify:studios`.

O comando roda as suítes Node, a verificação da distribuição, os cinco testes do Devlog, os testes Python do fluxo de vídeo e a montagem com consulta ao acervo pelo navegador. O resumo fica em `test-results/studios-verification/resumo.json`. Falhas ou testes obrigatórios pulados encerram a verificação com erro. As suítes específicas de outros módulos continuam disponíveis em seus comandos e configurações.

O workflow [CI](.github/workflows/ci.yml) roda em todo PR e push na `main`: lint, testes Node, build e as suítes Python verificadas. O pytest completo do backend roda como job informativo até as falhas conhecidas serem corrigidas.

## Implantação com Docker

`docker-compose.yml` sobe a web, a API dos Studios (`backend/Dockerfile`), PostgreSQL e Redis, com segredos lidos do `.env`. Aplique as migrações com `docker compose --profile migrate run --rm studios-migrate` e suba com `docker compose up -d`. Os workers de mídia, fala, visão e LLM usam as imagens próprias em `workers/`.

## Edição de vídeo pelo MCP

O servidor MCP `clicko-studios` permite criar projetos, enviar materiais, ver quadros, dirigir e exportar o MP4 pelo Claude Code ou Claude Desktop, sem API paga. Instale `pip install -r mcp-server/requirements.txt` no `.venv`, rode `npm run dev:local` e abra o Claude Code na raiz do repositório: o servidor está em `.mcp.json`. Para o Claude Desktop, use `node <repositório>/scripts/mcp-studios.mjs` como comando. Funciona só na máquina que roda os Studios.

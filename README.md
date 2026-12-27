<div align="center">

<img src="public/clicko-ai-studios-logo-stacked.png" alt="Clicko AI Studios" width="420" />

### Estúdios de imagem, vídeo e publicidade com IA, governança comercial e execução local

<!-- version-badge:start -->
[![Versão](https://img.shields.io/badge/vers%C3%A3o-0.23.4-FF5C5C?style=for-the-badge)](CHANGELOG.md)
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
<summary><b>v0.23.4</b> · 27/12/2026 · Alteração: Registra clickosolutions/Clicko-Studios como repositório exclusivo — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`cb0b737be`](https://github.com/clickosolutions/Clicko-Studios/commit/cb0b737be2ecbcdf5592037fa876f3f2d37a31f2)
- **Versão:** `0.23.4` (antes `0.23.3`)
- **Tipo:** Alteração

**Arquivos (2)**

- alterado: `AGENTS.md`
- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`

</details>

<details>
<summary><b>v0.23.3</b> · 26/12/2026 · Alteração: Reintegra Biblioteca privada e estabiliza KLIC, agendamentos e validações de persistência — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`974fa9031`](https://github.com/clickosolutions/Clicko-Studios/commit/974fa9031dcbbd20dca30811ba882e5c28dbf0b6)
- **Versão:** `0.23.3` (antes `0.23.2`)
- **Tipo:** Alteração

**Arquivos (45)**

- alterado: `.env.example`
- adicionado: `"Clicko - Desenvolvimento/01 Produto/Estabiliza\303\247\303\243o 04.md"`
- alterado: `Clicko - Desenvolvimento/01 Produto/Mapa do produto.md`
- alterado: `Clicko - Desenvolvimento/02 Planejamento/Roadmap.md`
- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`
- adicionado: `backend/alembic/versions/0028_studio_library_folders.py`
- adicionado: `backend/alembic/versions/0029_studio_library_parents.py`
- adicionado: `backend/alembic/versions/0030_merge_library_delivery.py`
- alterado: `backend/app/models.py`
- adicionado: `backend/app/routers/studio_library.py`
- adicionado: `backend/app/services/library_catalog.py`
- alterado: `backend/app/studio_app.py`
- adicionado: `backend/tests/test_library_browser.py`
- adicionado: `backend/tests/test_library_management.py`
- adicionado: `deploy/railway-api.toml`
- alterado: `scripts/check-public.mjs`
- adicionado: `scripts/qa-klic-batch.mjs`
- adicionado: `scripts/qa-library-browser.mjs`
- alterado: `scripts/qa-postgres.mjs`
- alterado: `server.ts`
- alterado: `server/integrations.test.ts`
- alterado: `server/integrations.ts`
- alterado: `server/klic/attachmentProcessing.ts`
- alterado: `server/klic/attachments.ts`
- alterado: `server/production.test.ts`
- alterado: `server/production.ts`
- alterado: `server/security/identity.postgres.ts`
- alterado: `server/studios/proxy.ts`
- alterado: `src/api.ts`
- alterado: `src/automations/automationModel.test.ts`
- alterado: `src/automations/automationModel.ts`
- alterado: `src/components/LibraryView.tsx`
- adicionado: `src/components/ListPagination.css`
- adicionado: `src/components/ListPagination.tsx`
- adicionado: `src/components/library/LibraryGallery.css`
- adicionado: `src/components/library/StudioCreations.tsx`
- adicionado: `src/components/library/libraryIndex.test.ts`
- adicionado: `src/components/library/libraryIndex.ts`
- adicionado: `src/components/library/studioLibrary.test.ts`
- adicionado: `src/components/library/studioLibrary.ts`
- … e mais 5 arquivos

</details>

<details>
<summary><b>v0.23.2</b> · 25/12/2026 · Alteração: Estabiliza identidade PostgreSQL, fila de e-mail, dependências e homologação local 03 — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`cab523af8`](https://github.com/clickosolutions/Clicko-Studios/commit/cab523af8b7be8e28dc7e987cab401e6b5d66c65)
- **Versão:** `0.23.2` (antes `0.23.1`)
- **Tipo:** Alteração

**Arquivos (31)**

- adicionado: `"Clicko - Desenvolvimento/01 Produto/Homologa\303\247\303\243o p\303\272blica 03.md"`
- alterado: `Clicko - Desenvolvimento/01 Produto/Mapa do produto.md`
- alterado: `Clicko - Desenvolvimento/02 Planejamento/Roadmap.md`
- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`
- alterado: `Dockerfile`
- alterado: `package-lock.json`
- alterado: `package.json`
- adicionado: `scripts/migrate-identity.mjs`
- alterado: `scripts/migrate-social.mjs`
- alterado: `scripts/qa-identity-browser.mjs`
- alterado: `scripts/qa-postgres.mjs`
- alterado: `scripts/qa-public-layout.mjs`
- alterado: `scripts/qa-social-store.mjs`
- alterado: `server.ts`
- alterado: `server/governance.ts`
- adicionado: `server/integrations/migrations/005_radar.sql`
- alterado: `server/integrations/postgresRepository.ts`
- alterado: `server/profileAvatar.test.ts`
- alterado: `server/radar/history.ts`
- adicionado: `server/security/authMail.ts`
- adicionado: `server/security/delivery.test.ts`
- adicionado: `server/security/governance-worker.cjs`
- adicionado: `server/security/governance.v1.sql`
- adicionado: `server/security/identity.postgres.ts`
- adicionado: `server/security/identity.ts`
- alterado: `src/App.tsx`
- adicionado: `src/components/AcceptTeamInvite.tsx`
- alterado: `src/components/LoginView.tsx`
- alterado: `src/components/SettingsView.tsx`
- adicionado: `src/operations/accountPreferences.ts`
- alterado: `vercel.json`

</details>

<details>
<summary><b>v0.23.1</b> · 25/12/2026 · Alteração: Prepara homologação isolada, proxy e migrações sociais na base oficial — <i>loursice-boop (@loursice-boop)</i></summary>

- **Autor:** loursice-boop (@loursice-boop)
- **Commit:** [`1abd10053`](https://github.com/clickosolutions/Clicko-Studios/commit/1abd10053e67242e03496880f0770a4c4dbd5ea6)
- **Versão:** `0.23.1` (antes `0.23.0`)
- **Tipo:** Alteração

**Arquivos (26)**

- adicionado: `"Clicko - Desenvolvimento/01 Produto/Homologa\303\247\303\243o p\303\272blica 02.md"`
- alterado: `Clicko - Desenvolvimento/01 Produto/Mapa do produto.md`
- alterado: `Clicko - Desenvolvimento/02 Planejamento/Roadmap.md`
- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`
- adicionado: `deploy/homologacao.json`
- alterado: `package.json`
- adicionado: `scripts/check-public.mjs`
- alterado: `scripts/migrate-social.mjs`
- adicionado: `scripts/public-origins.mjs`
- adicionado: `scripts/public-origins.test.mjs`
- adicionado: `scripts/qa-identity-browser.mjs`
- adicionado: `scripts/qa-postgres.mjs`
- adicionado: `scripts/qa-public-layout.mjs`
- adicionado: `scripts/qa-social-store.mjs`
- adicionado: `scripts/qa-staging-layout.mjs`
- adicionado: `scripts/stage-auth-vercel.mjs`
- adicionado: `scripts/verify-build.mjs`
- alterado: `server.ts`
- alterado: `server/governance.ts`
- alterado: `server/integrations.test.ts`
- alterado: `server/integrations.ts`
- alterado: `server/production.ts`
- adicionado: `server/stagingBoundary.test.ts`
- alterado: `src/components/ConnectedAccountsView.tsx`
- adicionado: `vercel.json`
- alterado: `vite.config.ts`

</details>

<details>
<summary><b>v0.23.0</b> · 12/12/2026 · Documentação: share both Obsidian vaults with the Clicko team — <i>Codex (@DuduSilvaai)</i></summary>

- **Autor:** Codex (@DuduSilvaai)
- **Commit:** [`04e2a3785`](https://github.com/clickosolutions/Clicko-Studios/commit/04e2a3785f8f688ee8995722c8821a68e2b50629)
- **Versão:** `0.23.0` (sem mudança de versão)
- **Tipo:** Documentação

**Arquivos (73)**

- alterado: `AGENTS.md`
- alterado: `"Clicko - Desenvolvimento/00 In\303\255cio.md"`
- alterado: `"Clicko - Desenvolvimento/01 Produto/Est\303\272dio de V\303\255deo.md"`
- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`
- alterado: `Clicko - Desenvolvimento/Como manter o cofre.md`
- adicionado: `"Clicko - Segundo C\303\251rebro/.gitignore"`
- adicionado: `"Clicko - Segundo C\303\251rebro/00 In\303\255cio.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/01 Dire\303\247\303\243o/Continuidade e dire\303\247\303\243o de motion na Clicko.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/01 Dire\303\247\303\243o/Decupagem.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/01 Dire\303\247\303\243o/Motion e aha est\303\251tico.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/01 Dire\303\247\303\243o/M\303\251todo de roteiro para an\303\272ncios e conte\303\272dos.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/01 Dire\303\247\303\243o/Narra\303\247\303\243o.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/01 Dire\303\247\303\243o/T\303\251cnicas de decupagem na pr\303\241tica.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/02 Som/Efeitos sonoros.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/02 Som/Fontes locais para narra\303\247\303\243o, trilha e efeitos.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/02 Som/Sons de fundo.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/02 Som/Trilha sonora.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/02 Som/Voz.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/03 Fluxo/Como a Clicko aprende com os cortes.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/03 Fluxo/Dirigir motion por camadas no MCP.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/03 Fluxo/Entrega para Claude.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/03 Fluxo/Hotspot Meu ISP - plano de produ\303\247\303\243o Cheguei.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/03 Fluxo/Laborat\303\263rio Clicko sem API - 2026-12-01.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/03 Fluxo/Laborat\303\263rio de dire\303\247\303\243o audiovisual.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/03 Fluxo/Pr\303\263ximo salto audiovisual - investiga\303\247\303\243o e decis\303\265es adiadas.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/03 Fluxo/Pr\303\263ximos experimentos.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/03 Fluxo/Revis\303\243o de corte.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/03 Fluxo/Revis\303\243o de dire\303\247\303\243o no laborat\303\263rio - 2026-12-03.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/04 Refer\303\252ncias/24 fichas de dire\303\247\303\243o sonora para a Clicko.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/04 Refer\303\252ncias/Auditoria est\303\251tica da produ\303\247\303\243o Clicko.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/04 Refer\303\252ncias/Ciclo da startup enxuta.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/04 Refer\303\252ncias/Cobertura de a\303\247\303\243o e linguagem visual na Clicko.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/04 Refer\303\252ncias/Decis\303\265es editoriais da Sol/Sol - acumular-prova.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/04 Refer\303\252ncias/Decis\303\265es editoriais da Sol/Sol - consequencia-humana.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/04 Refer\303\252ncias/Decis\303\265es editoriais da Sol/Sol - efeito-na-prova.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/04 Refer\303\252ncias/Decis\303\265es editoriais da Sol/Sol - gancho.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/04 Refer\303\252ncias/Decis\303\265es editoriais da Sol/Sol - pausa-e-revelacao.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/04 Refer\303\252ncias/Decis\303\265es editoriais da Sol/Sol - retomada-sonora.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/04 Refer\303\252ncias/Decis\303\265es editoriais da Sol/Sol - retorno-final.md"`
- adicionado: `"Clicko - Segundo C\303\251rebro/04 Refer\303\252ncias/Decis\303\265es editoriais da Sol/Sol - tipografia-e-hierarquia.md"`
- … e mais 33 arquivos

</details>

<details>
<summary><b>v0.23.0</b> · 09/12/2026 · Funcionalidade(studios): expand motion editing and editorial continuity — <i>Codex (@DuduSilvaai)</i></summary>

- **Autor:** Codex (@DuduSilvaai)
- **Commit:** [`640adef28`](https://github.com/clickosolutions/Clicko-Studios/commit/640adef286c00337c1dbca1325d2b3b6ccd49924)
- **Versão:** `0.23.0` (antes `0.22.0`)
- **Tipo:** Funcionalidade · escopo `studios`

**Arquivos (105)**

- adicionado: `.claude/skills/clicko-direcao-motion/SKILL.md`
- alterado: `.github/workflows/ci.yml`
- alterado: `AGENTS.md`
- adicionado: `Clicko - Desenvolvimento/01 Produto/Auditoria de emendas na Clicko.md`
- adicionado: `"Clicko - Desenvolvimento/01 Produto/Dire\303\247\303\243o de arte a partir da Sol.md"`
- alterado: `"Clicko - Desenvolvimento/01 Produto/Est\303\272dio de V\303\255deo.md"`
- alterado: `Clicko - Desenvolvimento/02 Planejamento/Roadmap.md`
- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`
- alterado: `backend/Dockerfile`
- alterado: `backend/Dockerfile.dockerignore`
- alterado: `backend/app/config.py`
- alterado: `backend/app/domain/studios/contracts.py`
- alterado: `backend/app/domain/studios/execution.py`
- adicionado: `backend/app/domain/studios/layered_scene.py`
- adicionado: `backend/app/domain/studios/professional_editing.py`
- alterado: `backend/app/domain/studios/scene_cards.py`
- adicionado: `backend/app/domain/studios/scene_exchange.py`
- adicionado: `backend/app/domain/studios/surface_tracking.py`
- alterado: `backend/app/domain/studios/timeline_editor.py`
- adicionado: `backend/app/domain/studios/timeline_transitions.py`
- alterado: `backend/app/domain/studios/video_direction.py`
- adicionado: `backend/app/providers/studios/blender_render_entry.py`
- adicionado: `backend/app/providers/studios/blender_runtime.py`
- adicionado: `backend/app/providers/studios/blender_spool.py`
- alterado: `backend/app/providers/studios/direction_media.py`
- alterado: `backend/app/providers/studios/direction_scene.py`
- alterado: `backend/app/providers/studios/ffmpeg_utility.py`
- adicionado: `backend/app/providers/studios/layered_scene_worker.py`
- adicionado: `backend/app/providers/studios/scene_exchange_media.py`
- alterado: `backend/app/providers/studios/sequence_review.py`
- adicionado: `backend/app/providers/studios/surface_tracking.py`
- adicionado: `backend/app/providers/studios/surface_tracking_runtime.py`
- alterado: `backend/app/providers/studios/timeline_ffmpeg.py`
- alterado: `backend/app/routers/studio_archive.py`
- alterado: `backend/app/routers/studio_direction.py`
- alterado: `backend/app/routers/studio_video.py`
- alterado: `backend/app/services/studios/craft_blender.py`
- alterado: `backend/app/services/studios/jobs.py`
- adicionado: `backend/app/services/studios/layered_scenes.py`
- adicionado: `backend/app/services/studios/motion_direction_cards.json`
- … e mais 65 arquivos

</details>

<details>
<summary><b>v0.22.0</b> · 07/12/2026 · Funcionalidade(mcp): integra direção sonora no Estúdio de Vídeo — <i>Codex (@DuduSilvaai)</i></summary>

- **Autor:** Codex (@DuduSilvaai)
- **Commit:** [`0120cf89f`](https://github.com/clickosolutions/Clicko-Studios/commit/0120cf89f926f7897329b650b962c9fc3df925fd)
- **Versão:** `0.22.0` (antes `0.21.0`)
- **Tipo:** Funcionalidade · escopo `mcp`

**Arquivos (35)**

- alterado: `"Clicko - Desenvolvimento/01 Produto/Est\303\272dio de V\303\255deo.md"`
- alterado: `Clicko - Desenvolvimento/02 Planejamento/Roadmap.md`
- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`
- alterado: `backend/app/config.py`
- alterado: `backend/app/domain/studios/editing_resources.py`
- alterado: `backend/app/domain/studios/scene_cards.py`
- alterado: `backend/app/domain/studios/video_assembly.py`
- alterado: `backend/app/domain/studios/video_direction.py`
- alterado: `backend/app/providers/studios/direction_media.py`
- alterado: `backend/app/routers/studio_direction.py`
- adicionado: `backend/app/services/studios/audio_direction_cards.json`
- alterado: `backend/app/services/studios/editing_resources.py`
- alterado: `backend/app/services/studios/external_policy.py`
- alterado: `backend/app/services/studios/llm_connections.py`
- adicionado: `backend/app/services/studios/music_catalog.py`
- alterado: `backend/app/services/studios/openrouter_media.py`
- adicionado: `backend/app/services/studios/production_budget.py`
- alterado: `backend/app/services/studios/scene_reference_intake.py`
- alterado: `backend/app/services/studios/scene_reference_search.py`
- adicionado: `backend/app/services/studios/scene_sound.py`
- adicionado: `backend/app/services/studios/sound_generation.py`
- adicionado: `backend/app/services/studios/sound_materials.py`
- alterado: `backend/app/services/studios/timeline_editor.py`
- alterado: `backend/app/services/studios/video_direction.py`
- alterado: `backend/app/services/studios/video_repertoire.py`
- alterado: `backend/tests/test_assembly_finishing.py`
- alterado: `backend/tests/test_music_ducking.py`
- alterado: `backend/tests/test_openrouter_media.py`
- alterado: `backend/tests/test_video_direction.py`
- adicionado: `benchmarks/studios/editing/sound-repertoire-pt-br.v1.json`
- adicionado: `docs/plans/2026-12-05-clicko-direcao-sonora-cinematografica.md`
- alterado: `docs/plans/2026-12-05-clicko-roteiro-materiais-prova-visual.md`
- alterado: `mcp-server/clicko_studios_mcp.py`
- alterado: `mcp-server/requirements.txt`
- alterado: `mcp-server/test_clicko_studios_mcp.py`

</details>

<details>
<summary><b>v0.21.0</b> · 05/12/2026 · Documentação: registra correções da auditoria, MCP, CI e Docker no README e no cofre — <i>Raphael Sparda</i></summary>

- **Autor:** Raphael Sparda
- **Commit:** [`3737995d6`](https://github.com/clickosolutions/Clicko-Studios/commit/3737995d63fcc18ad406963a7a907ad66a0b4d12)
- **Versão:** `0.21.0` (sem mudança de versão)
- **Tipo:** Documentação

**Descrição**

> Checklist da auditoria, devlog com commits e versão, nota do Estúdio de Vídeo
> com o servidor MCP, e seções do README sobre CI, implantação com Docker e
> edição de vídeo pelo MCP.

**Arquivos (4)**

- alterado: `"Clicko - Desenvolvimento/01 Produto/Est\303\272dio de V\303\255deo.md"`
- adicionado: `"Clicko - Desenvolvimento/02 Planejamento/Checklist de corre\303\247\303\265es da auditoria.md"`
- alterado: `"Clicko - Desenvolvimento/03 Hist\303\263rico/Devlog.md"`
- alterado: `README.md`

</details>

<details>
<summary><b>v0.21.0</b> · 05/12/2026 · CI: roda lint, testes, build e pytest em todo PR e push na main — <i>Raphael Sparda</i></summary>

- **Autor:** Raphael Sparda
- **Commit:** [`4178666f8`](https://github.com/clickosolutions/Clicko-Studios/commit/4178666f80f1df4b2b1ad811aa445b7293bbd5f4)
- **Versão:** `0.21.0` (sem mudança de versão)
- **Tipo:** CI

**Descrição**

> Job python bloqueante com os testes do MCP e as suítes verificadas dos
> Studios; pytest completo informativo até as falhas conhecidas serem corrigidas.
> O bot do devlog só usa chore(release) quando a versão muda.

**Arquivos (2)**

- adicionado: `.github/workflows/ci.yml`
- alterado: `.github/workflows/devlog.yml`

</details>

<details>
<summary><b>v0.21.0</b> · 05/12/2026 · Funcionalidade(mcp): servidor MCP do Estúdio de Vídeo para editar sem API paga — <i>Raphael Sparda</i></summary>

- **Autor:** Raphael Sparda
- **Commit:** [`77b73636b`](https://github.com/clickosolutions/Clicko-Studios/commit/77b73636b139f81c9a89e825a332677ed258adb4)
- **Versão:** `0.21.0` (antes `0.20.3`)
- **Tipo:** Funcionalidade · escopo `mcp`

**Descrição**

> clicko-studios expõe projetos, envio de materiais, quadros, análise, operações
> da direção, montagem FFmpeg e download pela API local dos Studios. O cliente
> MCP (Claude Code, Claude Desktop, Codex) faz a direção; a operação claude paga
> não é exposta. Aceita somente Studios em loopback e assina o token da ponte
> com a chave local. Launcher em scripts/mcp-studios.mjs, registro em .mcp.json
> e npm run mcp:studios.

**Arquivos (6)**

- adicionado: `.mcp.json`
- adicionado: `mcp-server/clicko_studios_mcp.py`
- adicionado: `mcp-server/requirements.txt`
- adicionado: `mcp-server/test_clicko_studios_mcp.py`
- alterado: `package.json`
- adicionado: `scripts/mcp-studios.mjs`

</details>

<details>
<summary><b>v0.20.3</b> · 05/12/2026 · Build(deploy): imagem da API dos Studios, compose e catálogo de evolução na web — <i>Raphael Sparda</i></summary>

- **Autor:** Raphael Sparda
- **Commit:** [`86fe37921`](https://github.com/clickosolutions/Clicko-Studios/commit/86fe3792171c4debdad0acff7974fb9f1c04f9b4)
- **Versão:** `0.20.3` (sem mudança de versão)
- **Tipo:** Build · escopo `deploy`

**Descrição**

> A imagem web passa a levar docs/evolution. Novos backend/Dockerfile (uvicorn,
> Alembic, layout /opt/clicko) e docker-compose.yml com web, Studios, migração,
> PostgreSQL e Redis. Não validado com Docker nesta máquina.

**Arquivos (5)**

- alterado: `Dockerfile`
- alterado: `Dockerfile.dockerignore`
- adicionado: `backend/Dockerfile`
- adicionado: `backend/Dockerfile.dockerignore`
- adicionado: `docker-compose.yml`

</details>

<details>
<summary><b>v0.20.3</b> · 05/12/2026 · Correção(video): restringe cena programática a gestores, com cota e runtime isolado — <i>Raphael Sparda</i></summary>

- **Autor:** Raphael Sparda
- **Commit:** [`61cef70fc`](https://github.com/clickosolutions/Clicko-Studios/commit/61cef70fc94d01b8c2f7cba3e4b08062d90662dc)
- **Versão:** `0.20.3` (antes `0.20.2`)
- **Tipo:** Correção · escopo `video`

**Descrição**

> A operação scene exige Owner ou Admin, respeita CLICKO_DIRECTION_SCENE_HOURLY_LIMIT
> por ambiente (429 ao exceder) e aceita CLICKO_DIRECTION_CONTAINER_RUNTIME
> (por exemplo runsc) no docker run. Comentário registra que a trava do
> orçamento de edição é global.

**Arquivos (5)**

- alterado: `backend/app/providers/studios/direction_scene.py`
- alterado: `backend/app/routers/studio_direction.py`
- alterado: `backend/app/services/studios/contextual_editing.py`
- alterado: `backend/app/services/studios/video_direction.py`
- alterado: `backend/tests/test_video_direction.py`

</details>

<details>
<summary><b>v0.20.2</b> · 05/12/2026 · Correção(api): protege proxy dos Studios, contexto do ambiente e prompts legados — <i>Raphael Sparda</i></summary>

- **Autor:** Raphael Sparda
- **Commit:** [`6c4b03bd5`](https://github.com/clickosolutions/Clicko-Studios/commit/6c4b03bd5893ceccdb049b31c8a1f88304b2cc79)
- **Versão:** `0.20.2` (antes `0.20.1`)
- **Tipo:** Correção · escopo `api`

**Descrição**

> - Proxy recusa segmentos . e .. (inclusive codificados) e confere o caminho
>   resolvido.
> - Rotas /api/ai/* debitam klic_credits; Radar e /api/ai usam o ambiente da
>   sessão e recusam workspaceId divergente.
> - Campos do usuário entram nos prompts como literais JSON e o contexto do
>   ambiente vai delimitado.
> - Rotas legadas usam o cliente da KLIC; chat autentica uma vez; sai o
>   brandCompatibilityScore heurístico.
> - /api/* inexistente responde 404 JSON; /api/capabilities exige sessão;
>   /api/ready não expõe o driver de armazenamento.

**Arquivos (7)**

- alterado: `server.ts`
- adicionado: `server/klic/legacyCredits.test.ts`
- adicionado: `server/klic/legacyCredits.ts`
- adicionado: `server/klic/promptSafety.test.ts`
- adicionado: `server/klic/promptSafety.ts`
- alterado: `server/studios/proxy.test.ts`
- alterado: `server/studios/proxy.ts`

</details>

<details>
<summary><b>v0.20.1</b> · 05/12/2026 · Correção(governanca): fecha registro por IDs do cliente, ordena eventos do Stripe e endurece login — <i>Raphael Sparda</i></summary>

- **Autor:** Raphael Sparda
- **Commit:** [`07cfc529a`](https://github.com/clickosolutions/Clicko-Studios/commit/07cfc529a2fbb764cf61a8b50e1d91eea94e1146)
- **Versão:** `0.20.1` (antes `0.20.0`)
- **Tipo:** Correção · escopo `governanca`

**Descrição**

> - /workspaces/register gera os IDs no servidor e exige a mesma origem; o seed
>   de demonstração só carrega em development e test.
> - Webhook do Stripe ignora eventos mais antigos que o último aplicado
>   (lastProviderEventCreated).
> - Limites de tentativa no cadastro e no login (IP+e-mail, e-mail, IP), scrypt
>   também para e-mail inexistente, mapa de tentativas limitado e regra de senha
>   no aceite de convite.
> - Compactação do estado antes de cada mutação (sessões e tokens vencidos,
>   auditoria por ambiente, eventos de cobrança por 90 dias).
> - Snapshot de rollback refeito depois das chamadas ao Stripe e do avatar.

**Arquivos (9)**

- alterado: `server/auth.test.ts`
- adicionado: `server/authThrottle.test.ts`
- alterado: `server/billing.test.ts`
- alterado: `server/governance.test.ts`
- alterado: `server/governance.ts`
- adicionado: `server/governanceCompaction.test.ts`
- adicionado: `server/governanceSeed.test.ts`
- alterado: `src/context/GovernanceContext.tsx`
- alterado: `src/types.ts`

</details>

<details>
<summary><b>v0.20.0</b> · 05/12/2026 · Documentação(video): distingue a prévia da restauração em Volta — <i>Codex (@codex)</i></summary>

- **Autor:** Codex (@codex)
- **Commit:** [`b1c25b56e`](https://github.com/clickosolutions/Clicko-Studios/commit/b1c25b56edaa9e82346548b91b0f12edc2a1c2a6)
- **Versão:** `0.20.0` (sem mudança de versão)
- **Tipo:** Documentação · escopo `video`

**Arquivos (1)**

- alterado: `docs/plans/2026-12-05-clicko-roteiro-materiais-prova-visual.md`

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

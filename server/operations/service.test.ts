import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { LocalOperationsRepository, validOperations } from "./repository";
import { OperationsService, type OperationActor } from "./service";
import type { InboxMessage } from "../../src/operations/contracts";
import type { WorkspaceMember } from "../../src/types";

const actor = (workspaceId = "w"): OperationActor => ({
  workspaceId,
  accountType: "company",
  user: {
    id: "owner",
    workspaceId,
    name: "Usuário do teste",
    role: "master",
    status: "active",
    modules: ["workspace", "connected-accounts", "ai-chat"],
    scope: {
      allClients: true,
      clientIds: [],
      allProjects: true,
      projectIds: [],
      allSocialAccounts: true,
      socialAccountIds: [],
      resourceIds: [],
    },
  } as WorkspaceMember,
});
const make = (
  repository = new LocalOperationsRepository(null),
  members: WorkspaceMember[] = [actor().user],
) =>
  new OperationsService(repository, {
    clientOwned: (workspace, id) => workspace === "w" && id === "client-ok",
    members: () => members,
  });

test("projects/tasks persist with revisions, comments and library references; restart restores exact data", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "clicko-operations-"));
  const file = path.join(dir, "operations.json");
  const service = make(new LocalOperationsRepository(file));
  const owner = actor();
  const project = await service.createProject(owner, {
    name: "Projeto fixture explícito",
    clientId: "client-ok",
    dueDate: "2026-12-10",
  });
  const task = await service.createTask(owner, project.id, {
    title: "Entregar peça fixture",
    assigneeId: "owner",
    priority: "high",
    dueDate: "2026-12-07",
  });
  const changed = await service.updateTask(owner, task.id, {
    expectedRevision: 1,
    status: "in_progress",
    comment: "Comentário de teste",
    links: [
      { kind: "library", id: "fixture-asset", label: "Arquivo de teste" },
    ],
  });
  assert.equal(changed.revision, 2);
  assert.equal(changed.comments.length, 1);
  assert.equal(changed.links.length, 1);
  const restored = make(new LocalOperationsRepository(file));
  const state = await restored.projects(owner);
  assert.equal(state.projects[0].clientId, "client-ok");
  assert.equal(state.tasks[0].comments[0].body, "Comentário de teste");
  assert.equal(state.tasks[0].dueDate, "2026-12-07");
  assert.equal((await restored.projects(actor("foreign"))).projects.length, 0);
  assert.doesNotMatch(readFileSync(file, "utf8"), /accessToken|passwordHash/);
});
test("project and task writes reject stale revisions without losing the winning update", async () => {
  const service = make();
  const owner = actor();
  const project = await service.createProject(owner, {
    name: "Revision fixture",
  });
  const task = await service.createTask(owner, project.id, {
    title: "Primeira",
  });
  await service.updateTask(owner, task.id, {
    expectedRevision: 1,
    title: "Vencedora",
  });
  await assert.rejects(
    () =>
      service.updateTask(owner, task.id, {
        expectedRevision: 1,
        title: "Antiga",
      }),
    { code: "REVISION_CONFLICT" },
  );
  assert.equal((await service.projects(owner)).tasks[0].title, "Vencedora");
  await service.updateProject(owner, project.id, {
    expectedRevision: 1,
    status: "archived",
  });
  await assert.rejects(
    () => service.createTask(owner, project.id, { title: "Não criar" }),
    { code: "PROJECT_CLOSED" },
  );
});
test("foreign clients, foreign projects and personal access are rejected", async () => {
  const service = make();
  const owner = actor();
  await assert.rejects(
    () =>
      service.createProject(owner, {
        name: "Invalid",
        clientId: "foreign-client",
      }),
    { code: "CLIENT_SCOPE_DENIED" },
  );
  const project = await service.createProject(owner, { name: "Owned" });
  await assert.rejects(
    () =>
      service.createTask(actor("foreign"), project.id, { title: "No access" }),
    { code: "PROJECT_NOT_FOUND" },
  );
  await assert.rejects(
    () => service.projects({ ...owner, accountType: "personal" }),
    { code: "CORPORATE_REQUIRED" },
  );
});
test("restricted project scopes cannot read or change unassigned work, even on the same client", async () => {
  const service = make();
  const owner = actor();
  const project = await service.createProject(owner, {
    name: "Private",
    clientId: "client-ok",
  });
  const limited = {
    ...owner,
    user: {
      ...owner.user,
      id: "restricted",
      role: "manager" as const,
      scope: {
        allClients: false,
        clientIds: ["client-ok"],
        allProjects: false,
        projectIds: [],
        allSocialAccounts: false,
        socialAccountIds: [],
        resourceIds: [],
      },
    },
  };
  assert.deepEqual((await service.projects(limited)).projects, []);
  await assert.rejects(
    () =>
      service.updateProject(limited, project.id, {
        expectedRevision: 1,
        name: "No",
      }),
    { code: "PROJECT_NOT_FOUND" },
  );
});
test("read-only roles cannot create or mutate tasks", async () => {
  const owner = actor();
  const service = make();
  const project = await service.createProject(owner, {
    name: "Read-only fixture",
  });
  const reader = {
    ...owner,
    user: { ...owner.user, role: "analyst" as const },
  };
  await assert.rejects(() => service.createProject(reader, { name: "No" }), {
    code: "PERMISSION_DENIED",
  });
  await assert.rejects(
    () => service.createTask(reader, project.id, { title: "No" }),
    { code: "PERMISSION_DENIED" },
  );
});
test("assignment must target an active, authorized member in this workspace", async () => {
  const owner = actor();
  const other = { ...owner.user, id: "other", workspaceId: "foreign" };
  const service = make(undefined, [owner.user, other]);
  const project = await service.createProject(owner, { name: "Assignment" });
  await assert.rejects(
    () =>
      service.createTask(owner, project.id, {
        title: "No",
        assigneeId: "other",
      }),
    { code: "ASSIGNEE_SCOPE_DENIED" },
  );
  await assert.rejects(
    () =>
      service.createTask(owner, project.id, {
        title: "No",
        assigneeId: "missing",
      }),
    { code: "ASSIGNEE_SCOPE_DENIED" },
  );
});
test("input limits, enums, impossible dates and incomplete comments fail atomically", async () => {
  const service = make();
  const owner = actor();
  await assert.rejects(
    () => service.createProject(owner, { name: "x", dueDate: "2026-02-30" }),
    { code: "INVALID_DATE" },
  );
  await assert.rejects(
    () => service.createProject(owner, { name: "x".repeat(161) }),
    { code: "INVALID_INPUT" },
  );
  const project = await service.createProject(owner, { name: "Input fixture" });
  const task = await service.createTask(owner, project.id, { title: "x" });
  await assert.rejects(
    () =>
      service.updateTask(owner, task.id, {
        expectedRevision: 1,
        status: "arbitrary-command",
      }),
    { code: "INVALID_INPUT" },
  );
  await assert.rejects(
    () =>
      service.updateTask(owner, task.id, {
        expectedRevision: 1,
        title: "Should not persist",
        comment: " ",
      }),
    { code: "INVALID_INPUT" },
  );
  assert.equal((await service.projects(owner)).tasks[0].title, "x");
});
test("an external disk conflict never reports success or commits memory-only changes", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "clicko-operations-conflict-"));
  const file = path.join(dir, "data.json");
  const repo = new LocalOperationsRepository(file);
  const service = make(repo);
  writeFileSync(file, JSON.stringify({ version: 1, workspaces: [] })); // Deliberately different serialization from the initial store.
  writeFileSync(file, '{"version":1,"workspaces":[] }');
  await assert.rejects(
    () => service.createProject(actor(), { name: "Not committed" }),
    /CONFLICT/,
  );
  assert.equal((await service.projects(actor())).projects.length, 0);
});
test("inbox ingestion is idempotent, preserves manual triage and never creates demo messages", async () => {
  const service = make();
  const owner = actor();
  assert.deepEqual(await service.inbox(owner), []);
  const messages: InboxMessage[] = [
    {
      id: "real-provider-fixture-message",
      author: "Fixture explicit",
      body: "Preço?",
      createdAt: "2026-12-03T12:00:00Z",
      direction: "inbound",
    },
  ];
  const input = [
    {
      providerThreadId: "provider-fixture",
      kind: "comment" as const,
      title: "Fixture",
      author: "Fixture",
      messages,
      createdAt: "2026-12-03T12:00:00Z",
      updatedAt: "2026-12-03T12:00:00Z",
    },
  ];
  await service.ingestInbox(
    owner,
    { id: "connection-fixture", provider: "youtube" },
    input,
  );
  const thread = (await service.inbox(owner))[0];
  await service.updateInbox(owner, thread.id, {
    expectedRevision: 1,
    category: "sales",
    status: "pending",
  });
  await service.ingestInbox(
    owner,
    { id: "connection-fixture", provider: "youtube" },
    input,
  );
  const state = await service.inbox(owner);
  assert.equal(state.length, 1);
  assert.equal(state[0].revision, 2);
  assert.equal(state[0].category, "sales");
  assert.equal(state[0].status, "pending");
  const limited = {
    ...owner,
    user: {
      ...owner.user,
      role: "social_media" as const,
      scope: {
        allClients: true,
        clientIds: [],
        allProjects: true,
        projectIds: [],
        allSocialAccounts: false,
        socialAccountIds: [],
        resourceIds: [],
      },
    },
  };
  assert.deepEqual(await service.inbox(limited), []);
  await assert.rejects(
    () =>
      service.updateInbox(limited, thread.id, {
        expectedRevision: 2,
        status: "resolved",
      }),
    { code: "THREAD_NOT_FOUND" },
  );
});
test("radar references are private by user, validated and revision-protected", async () => {
  const service = make();
  const owner = actor();
  await assert.rejects(
    () =>
      service.createMonitor(owner, {
        name: "x",
        term: "x",
        kind: "competitor",
        url: "javascript:alert(1)",
      }),
    { code: "INVALID_URL" },
  );
  const row = await service.createMonitor(owner, {
    name: "Referência fixture",
    term: "marketing",
    kind: "keyword",
    region: "BR",
  });
  assert.equal((await service.monitors(owner)).length, 1);
  assert.equal(
    (await service.monitors({ ...owner, user: { ...owner.user, id: "other" } }))
      .length,
    0,
  );
  await assert.rejects(() => service.removeMonitor(owner, row.id, 5), {
    code: "REVISION_CONFLICT",
  });
  await service.removeMonitor(owner, row.id, 1);
  assert.equal((await service.monitors(owner)).length, 0);
});
test("private operational stores reject public directories", () => {
  assert.throws(
    () =>
      new LocalOperationsRepository(
        path.resolve("public", "must-not-create.json"),
      ),
    /PRIVATE_STORAGE_REQUIRED/,
  );
  assert.throws(
    () =>
      new LocalOperationsRepository(
        path.resolve("dist", "must-not-create.json"),
      ),
    /PRIVATE_STORAGE_REQUIRED/,
  );
});
test("malformed nested persistence and cross-workspace entities are rejected before loading", async () => {
  assert.equal(
    validOperations({
      workspaceId: "w",
      projects: [{ id: "incomplete" }],
      tasks: [],
      inbox: [],
      monitors: [],
      events: [],
    }),
    false,
  );
  const service = make();
  await service.createProject(actor(), { name: "Validation fixture" });
  const state = await service.repository.read("w");
  state.projects[0].workspaceId = "foreign";
  assert.equal(validOperations(state), false);
});
test("operational audit includes only authorized resources and never exposes another workspace", async () => {
  const service = make();
  const owner = actor();
  await service.createProject(owner, { name: "Audit fixture" });
  assert.equal((await service.events(owner)).length, 1);
  assert.equal((await service.events(actor("foreign"))).length, 0);
  await assert.rejects(
    () =>
      service.events({ ...owner, user: { ...owner.user, role: "analyst" } }),
    { code: "PERMISSION_DENIED" },
  );
});

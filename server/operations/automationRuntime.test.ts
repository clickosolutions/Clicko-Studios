import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import {
  AutomationRuntime,
  RuntimeError,
  validRuntime,
  type RuntimeDirectory,
} from "./automationRuntime";
import { LocalOperationsRepository } from "./repository";
import { OperationsService, type OperationActor } from "./service";
import type { Flow } from "../../src/automations/automationModel";
import type { WorkspaceMember } from "../../src/types";

// Declared OFFLINE fixtures. These verify internal durability, never a social API.
const actor: OperationActor = {
  workspaceId: "fixture-w",
  accountType: "company",
  user: {
    id: "fixture-owner",
    workspaceId: "fixture-w",
    role: "master",
    status: "active",
    modules: ["automations", "workspace"],
  } as WorkspaceMember,
};
const flow = (
  nodes: Flow["nodes"] = [
    {
      id: "notice",
      type: "notify",
      label: "Fixture notice",
      details: "Offline internal test only",
    },
  ],
): Flow => ({
  id: "fixture-flow",
  title: "Fixture workflow",
  trigger: "Explicit test trigger",
  isActive: false,
  executionsCount: 0,
  updatedAt: "2026-12-04T12:00:00Z",
  nodes: [
    {
      id: "start",
      type: "trigger",
      label: "Start",
      details: "Structured event",
    },
    ...nodes,
  ],
});
function setup(repository = new LocalOperationsRepository(null)) {
  let now = Date.now(),
    revoked = false,
    transient = false;
  const directory: RuntimeDirectory = {
    actor: (_workspace, id) =>
      !revoked && id === actor.user.id ? actor : undefined,
    clientOwned: () => false,
    approval: () => undefined,
    approved: () => [],
    authorize: () => {
      if (transient)
        throw new RuntimeError(
          "FIXTURE_TRANSIENT",
          503,
          "Offline fault injection",
        );
    },
  };
  return {
    repository,
    directory,
    runtime: new AutomationRuntime(repository, directory, () => now),
    advance: (ms: number) => {
      now += ms;
    },
    revoke: () => {
      revoked = true;
    },
    transient: (value: boolean) => {
      transient = value;
    },
  };
}
const config = (type = "manual", selected = flow()) => ({
  flow: selected,
  trigger: type,
  recipientId: actor.user.id,
  clientId: null,
  active: true,
});
test("internal manual execution persists a real notification exactly once across duplicate requests and concurrent ticks", async () => {
  const f = setup(),
    definition = await f.runtime.save(actor, config());
  await Promise.all([
    f.runtime.manual(actor, definition.id, "same-request-key"),
    f.runtime.manual(actor, definition.id, "same-request-key"),
  ]);
  await Promise.all([
    f.runtime.tick(actor.workspaceId),
    f.runtime.tick(actor.workspaceId),
  ]);
  const result = await f.runtime.view(actor);
  assert.equal(result.runs.length, 1);
  assert.equal(result.runs[0].status, "completed");
  assert.equal(result.notifications.length, 1);
  assert.match(result.runs[0].history[0].code, /STORED/);
  assert.equal(
    (await f.runtime.notifications({ ...actor, workspaceId: "foreign" }))
      .length,
    0,
  );
});
test("a manual trigger never starts another manual definition", async () => {
  const f = setup(),
    one = await f.runtime.save(actor, config());
  await f.runtime.save(actor, config());
  await f.runtime.manual(actor, one.id, "isolated-request");
  assert.equal((await f.runtime.view(actor)).runs.length, 1);
});
test("wait deadlines and step position survive an actual disk reopen; replay does not repeat a notification", async (t) => {
  const parent = path.resolve(tmpdir()),
    folder = mkdtempSync(path.join(parent, "clicko-durable-audit-"));
  t.after(() => {
    if (
      path.dirname(path.resolve(folder)) === parent &&
      path.basename(folder).startsWith("clicko-durable-audit-")
    )
      rmSync(folder, { recursive: true, force: true });
  });
  const file = path.join(folder, "operations.json"),
    f = setup(new LocalOperationsRepository(file));
  const definition = await f.runtime.save(
    actor,
    config(
      "manual",
      flow([
        {
          id: "wait",
          type: "wait",
          label: "Wait",
          details: "Offline one minute",
          minutes: 1,
        },
        {
          id: "notice",
          type: "notify",
          label: "After wait",
          details: "Recovered from disk",
        },
      ]),
    ),
  );
  await f.runtime.manual(actor, definition.id, "persistent-request");
  await f.runtime.tick(actor.workspaceId);
  const due = Date.parse((await f.runtime.view(actor)).runs[0].dueAt);
  const restored = new AutomationRuntime(
    new LocalOperationsRepository(file),
    f.directory,
    () => due + 1000,
  );
  assert.equal((await restored.view(actor)).runs[0].status, "waiting");
  await restored.tick(actor.workspaceId);
  await restored.tick(actor.workspaceId);
  assert.equal((await restored.view(actor)).notifications.length, 1);
  assert.equal((await restored.view(actor)).runs[0].status, "completed");
});
test("project writes atomically enqueue a matching workflow without fabricated browser events", async () => {
  const f = setup();
  await f.runtime.save(actor, config("project.created"));
  const operations = new OperationsService(f.repository, {
    clientOwned: () => false,
    members: () => [actor.user],
  });
  await operations.createProject(actor, { name: "Declared fixture project" });
  f.advance(1000);
  assert.equal((await f.runtime.view(actor)).runs.length, 1);
  await f.runtime.tick(actor.workspaceId);
  assert.equal((await f.runtime.view(actor)).notifications.length, 1);
});
test("a failed condition blocks the run and does not pretend an action happened", async () => {
  const f = setup();
  await f.runtime.save(actor, {
    ...config(
      "project.created",
      flow([
        {
          id: "condition",
          type: "condition",
          label: "Need archived",
          details: "Structured status only",
        },
        {
          id: "notice",
          type: "notify",
          label: "Never",
          details: "Never delivered",
        },
      ]),
    ),
    conditionStatus: "archived",
  });
  await new OperationsService(f.repository, {
    clientOwned: () => false,
    members: () => [actor.user],
  }).createProject(actor, { name: "Fixture active" });
  f.advance(1000);
  await f.runtime.tick(actor.workspaceId);
  const view = await f.runtime.view(actor);
  assert.equal(view.runs[0].status, "blocked");
  assert.equal(view.notifications.length, 0);
});
test("revocation and pause cancel or block pending work before writing any effect", async () => {
  const f = setup(),
    def = await f.runtime.save(actor, config());
  await f.runtime.manual(actor, def.id, "revocation-key");
  f.revoke();
  await f.runtime.tick(actor.workspaceId);
  assert.equal(
    (await f.repository.read(actor.workspaceId)).automationRuntime!.runs[0]
      .status,
    "blocked",
  );
  assert.equal(
    (await f.repository.read(actor.workspaceId)).automationRuntime!
      .notifications.length,
    0,
  );
  const g = setup(),
    paused = await g.runtime.save(actor, config());
  await g.runtime.manual(actor, paused.id, "pause-request-key");
  await g.runtime.save(actor, {
    ...paused,
    expectedRevision: paused.revision,
    active: false,
  });
  await g.runtime.tick(actor.workspaceId);
  assert.equal((await g.runtime.view(actor)).runs[0].status, "cancelled");
});
test("transient failures retry with durable backoff and terminate after the bounded attempt limit", async () => {
  const f = setup(),
    def = await f.runtime.save(actor, config());
  await f.runtime.manual(actor, def.id, "retry-request-key");
  f.transient(true);
  await f.runtime.tick(actor.workspaceId);
  assert.equal((await f.runtime.view(actor)).runs[0].status, "retrying");
  await f.runtime.tick(actor.workspaceId);
  assert.equal((await f.runtime.view(actor)).runs[0].attempts, 1);
  f.advance(2001);
  f.transient(false);
  await f.runtime.tick(actor.workspaceId);
  assert.equal((await f.runtime.view(actor)).notifications.length, 1);
  const g = setup(),
    d = await g.runtime.save(actor, config());
  await g.runtime.manual(actor, d.id, "max-retry-request");
  g.transient(true);
  for (let i = 0; i < 3; i++) {
    g.advance(9000);
    await g.runtime.tick(actor.workspaceId);
  }
  assert.equal((await g.runtime.view(actor)).runs[0].status, "failed");
  assert.equal((await g.runtime.view(actor)).notifications.length, 0);
  const failed = (await g.runtime.view(actor)).runs[0];
  g.transient(false);
  await g.runtime.retry(actor, failed.id, failed.updatedAt);
  await g.runtime.tick(actor.workspaceId);
  assert.equal((await g.runtime.view(actor)).notifications.length, 1);
  await assert.rejects(
    () => g.runtime.retry(actor, failed.id, failed.updatedAt),
    { code: "REVISION_CONFLICT" },
  );
});
test("unsupported external steps, bad conditions, stale writes and personal access fail closed", async () => {
  const f = setup();
  for (const type of [
    "publish",
    "schedule",
    "ai_generate",
    "image_studio",
  ] as const)
    await assert.rejects(
      () =>
        f.runtime.save(
          actor,
          config(
            "manual",
            flow([
              {
                id: "external",
                type,
                label: "Forbidden fixture",
                details: "No external request",
              },
            ]),
          ),
        ),
      { code: "AUTOMATION_HANDLER_UNAVAILABLE" },
    );
  await assert.rejects(
    () => f.runtime.save({ ...actor, accountType: "personal" }, config()),
    { code: "AUTOMATION_ACCESS_DENIED" },
  );
  await assert.rejects(
    () => f.runtime.save(actor, { ...config(), clientId: "foreign" }),
    { code: "AUTOMATION_CLIENT_DENIED" },
  );
  const d = await f.runtime.save(actor, config());
  await assert.rejects(
    () => f.runtime.save(actor, { ...d, expectedRevision: 0 }),
    { code: "REVISION_CONFLICT" },
  );
  assert.equal(
    validRuntime({ definitions: [{ id: "bad" }], runs: [], notifications: [] }),
    false,
  );
});

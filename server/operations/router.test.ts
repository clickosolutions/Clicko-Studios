import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createGovernanceRouter } from "../governance";
import { createOperationsRouter } from "./router";
import { LocalOperationsRepository } from "./repository";

test("real HTTP workflow: authentication, project/task persistence, triage safety and personal/corporate boundaries", async (t) => {
  const app = express();
  app.use(express.json());
  app.use("/governance", createGovernanceRouter({ dataFile: null }));
  app.use(
    "/operations",
    createOperationsRouter({ repository: new LocalOperationsRepository(null) }),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const owner = { "x-workspace-id": "ws-1", "x-user-id": "usr-master" };
  const call = (
    route: string,
    method = "GET",
    input?: unknown,
    headers: Record<string, string> = owner,
  ) =>
    fetch(base + route, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      ...(input ? { body: JSON.stringify(input) } : {}),
    });
  await t.test(
    "anonymous and foreign-origin writes are denied before any persistence",
    async () => {
      assert.equal(
        (await call("/operations/projects", "GET", undefined, {})).status,
        401,
      );
      assert.equal(
        (
          await call(
            "/operations/projects",
            "POST",
            { name: "Blocked" },
            { ...owner, origin: "https://foreign.test" },
          )
        ).status,
        403,
      );
      assert.equal(
        (await (await call("/operations/projects")).json()).projects.length,
        0,
      );
    },
  );
  let projectId = "",
    taskId = "";
  await t.test(
    "project -> task -> assignment -> comment -> Kanban -> reload completes against the backend",
    async () => {
      const create = await call("/operations/projects", "POST", {
        name: "HTTP fixture explícito",
      });
      assert.equal(create.status, 200);
      projectId = (await create.json()).id;
      const task = await call(
        `/operations/projects/${projectId}/tasks`,
        "POST",
        { title: "Entrega HTTP fixture", assigneeId: "usr-master" },
      );
      assert.equal(task.status, 200);
      taskId = (await task.json()).id;
      const changed = await call(`/operations/tasks/${taskId}`, "PATCH", {
        expectedRevision: 1,
        status: "review",
        comment: "Revisão de teste",
        priority: "urgent",
      });
      assert.equal(changed.status, 200);
      const state = await (await call("/operations/projects")).json();
      assert.equal(state.projects[0].id, projectId);
      assert.equal(state.tasks[0].status, "review");
      assert.equal(state.tasks[0].comments[0].body, "Revisão de teste");
      assert.doesNotMatch(
        JSON.stringify(state.members),
        /password|email|permissions|scope/,
      );
      const history = await (await call("/operations/events")).json();
      assert.ok(
        history.events.some((row: any) => row.action === "task.updated"),
      );
      assert.ok(history.events.every((row: any) => row.workspaceId === "ws-1"));
    },
  );
  await t.test(
    "stale and invalid mutations fail without changing the saved content",
    async () => {
      assert.equal(
        (
          await call(`/operations/tasks/${taskId}`, "PATCH", {
            expectedRevision: 1,
            status: "done",
          })
        ).status,
        409,
      );
      assert.equal(
        (
          await call(`/operations/tasks/${taskId}`, "PATCH", {
            expectedRevision: 2,
            status: "execute-shell",
          })
        ).status,
        422,
      );
      const state = await (await call("/operations/projects")).json();
      assert.equal(state.tasks[0].status, "review");
    },
  );
  await t.test(
    "Personal cannot access corporate projects and unknown connections cannot manufacture an inbox",
    async () => {
      assert.equal(
        (
          await call("/operations/projects", "GET", undefined, {
            "x-workspace-id": "ws-personal",
            "x-user-id": "usr-master-personal",
          })
        ).status,
        403,
      );
      const result = await call("/operations/inbox/sync", "POST", {
        connectionId: "not-a-real-connection",
      });
      assert.ok([404, 503].includes(result.status));
      const inbox = await (await call("/operations/inbox")).json();
      assert.deepEqual(inbox.threads, []);
    },
  );
  await t.test(
    "radar monitor creates, survives reload, rejects foreign origin and removes only the expected revision",
    async () => {
      const create = await call("/operations/radar/monitors", "POST", {
        name: "Mercado fixture",
        kind: "keyword",
        term: "marketing",
        region: "BR",
      });
      assert.equal(create.status, 200);
      const monitor = await create.json();
      assert.equal(
        (await (await call("/operations/radar/monitors")).json()).monitors
          .length,
        1,
      );
      assert.equal(
        (
          await call(
            `/operations/radar/monitors/${monitor.id}`,
            "DELETE",
            { expectedRevision: 1 },
            { ...owner, origin: "https://foreign.test" },
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await call(`/operations/radar/monitors/${monitor.id}`, "DELETE", {
            expectedRevision: 2,
          })
        ).status,
        409,
      );
      assert.equal(
        (
          await call(`/operations/radar/monitors/${monitor.id}`, "DELETE", {
            expectedRevision: 1,
          })
        ).status,
        200,
      );
    },
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createGovernanceRouter } from "../governance";
import { createOperationsRouter } from "./router";
import { LocalOperationsRepository } from "./repository";

test("HTTP ecosystem: approval -> durable internal workflow -> recipient notification, without publishing", async (t) => {
  const app = express(),
    repository = new LocalOperationsRepository(null);
  app.use(express.json());
  app.use("/governance", createGovernanceRouter({ dataFile: null }));
  app.use("/operations", createOperationsRouter({ repository }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const headers = {
    "Content-Type": "application/json",
    "x-workspace-id": "ws-1",
    "x-user-id": "usr-master",
  };
  const call = (
    route: string,
    body?: unknown,
    extra: Record<string, string> = {},
  ) =>
    fetch(base + route, {
      method: body ? "POST" : "GET",
      headers: { ...headers, ...extra },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const definition = {
    flow: {
      id: "http-approval-notice",
      title: "Declared HTTP test workflow",
      trigger: "approval.approved",
      nodes: [
        {
          id: "trigger",
          type: "trigger",
          label: "Approval",
          details: "Verified approval event",
        },
        {
          id: "notification",
          type: "notify",
          label: "HTTP approval received",
          details: "Internal test record, not a social message",
        },
      ],
    },
    trigger: "approval.approved",
    recipientId: "usr-master",
    clientId: null,
    active: true,
  };
  const saved = await call("/operations/automations", definition);
  assert.equal(saved.status, 200);
  const denied = await call("/operations/automations", definition, {
    origin: "https://foreign.example",
  });
  assert.equal(denied.status, 403);
  const submitted = await call("/governance/approvals", {
    title: "Declared integration fixture",
    contentId: "integration-fixture-approved",
    copy: "Offline only",
    platform: "instagram",
    format: "post",
  });
  assert.equal(submitted.status, 201);
  const approval = await submitted.json();
  const approved = await call(`/governance/approvals/${approval.id}/actions`, {
    action: "approve",
  });
  assert.equal(approved.status, 200);
  assert.equal((await approved.json()).stage, "approved");
  assert.equal((await call("/operations/automations/process", {})).status, 200);
  assert.equal((await call("/operations/automations/process", {})).status, 200);
  const result = await (await call("/operations/automations")).json();
  assert.equal(result.runs.length, 1);
  assert.equal(result.runs[0].status, "completed");
  assert.equal(result.notifications.length, 1);
  const notifications = await (await call("/operations/notifications")).json();
  assert.equal(notifications.workspaceId, "ws-1");
  assert.equal(notifications.notifications[0].title, "HTTP approval received");
  const ownApprovals = await (await call("/governance/approvals")).json();
  assert.equal(
    ownApprovals.find((row: any) => row.id === approval.id).stage,
    "approved",
  );
  assert.equal(
    ownApprovals.find((row: any) => row.id === approval.id).publishedAt,
    undefined,
  );
  const project = await (
    await call("/operations/projects", { name: "Declared linked project" })
  ).json();
  const task = await (
    await call(`/operations/projects/${project.id}/tasks`, {
      title: "Review linked approval",
      assigneeId: "usr-master",
    })
  ).json();
  const linked = await fetch(base + `/operations/tasks/${task.id}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({
      expectedRevision: 1,
      links: [
        { kind: "approvals", id: approval.id, label: "Approval reference" },
      ],
      status: "review",
    }),
  });
  assert.equal(linked.status, 200);
  const reloaded = await (await call("/operations/projects")).json();
  assert.equal(reloaded.tasks[0].links[0].id, approval.id);
  assert.equal(
    (
      await call("/operations/automations", undefined, {
        "x-workspace-id": "ws-personal",
        "x-user-id": "usr-master-personal",
      })
    ).status,
    403,
  );
  assert.equal((await repository.read("foreign")).automationRuntime, undefined);
});

import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createGovernanceRouter } from "./governance";

test("authenticated governance writes reject a foreign origin without mutating licences", async (t) => {
  const app = express();
  app.use(express.json());
  app.use("/api", createGovernanceRouter({ dataFile: null }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  const headers = {
    "x-workspace-id": "ws-1",
    "x-user-id": "usr-master",
    "Content-Type": "application/json",
  };
  const before = await (await fetch(base + "/licenses", { headers })).json();
  const available = before.find((row: any) => row.memberId !== "usr-master");
  assert.ok(available);
  const result = await fetch(base + "/licenses/" + available.id, {
    method: "PATCH",
    headers: {
      ...headers,
      origin: "https://foreign.example",
      "sec-fetch-site": "cross-site",
    },
    body: JSON.stringify({ status: "suspended" }),
  });
  assert.equal(result.status, 403);
  const after = await (await fetch(base + "/licenses", { headers })).json();
  assert.deepEqual(after, before);
});

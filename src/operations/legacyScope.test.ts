import test from "node:test";
import assert from "node:assert/strict";
import {
  preserveClientAttribution,
  campaignForClient,
  preserveLegacyCache,
} from "./legacyScope";
test("legacy assets and posts keep unknown attribution unknown and never adopt a foreign workspace", () => {
  const rows = [
    { id: "unknown" },
    { id: "known", workspaceId: "a", clientId: "client-a" },
    { id: "foreign", workspaceId: "b", clientId: "client-b" },
  ];
  assert.deepEqual(preserveClientAttribution(rows, "a"), rows.slice(0, 2));
  assert.equal(preserveClientAttribution(rows, "a")[0].clientId, undefined);
});
test("switching client clears a previous unrelated campaign instead of keeping stale context", () => {
  const campaigns = [
    { id: "a", clientId: "ca" },
    { id: "b", clientId: "cb" },
  ];
  assert.equal(campaignForClient(campaigns, "ca"), "a");
  assert.equal(campaignForClient(campaigns, "missing"), undefined);
  assert.equal(campaignForClient(campaigns, undefined), undefined);
});
test("legacy cache preservation never overwrites a prior backup and propagates quota errors", () => {
  const values = new Map<string, string>(),
    storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
  preserveLegacyCache(storage, "workspace", "original");
  preserveLegacyCache(storage, "workspace", "later");
  assert.equal(values.get("workspace:pre-integration-audit-v1"), "original");
  assert.throws(
    () =>
      preserveLegacyCache(
        {
          getItem: () => null,
          setItem: () => {
            throw new Error("QUOTA");
          },
        },
        "workspace",
        "original",
      ),
    /QUOTA/,
  );
});

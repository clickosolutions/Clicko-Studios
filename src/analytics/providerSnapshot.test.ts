import test from "node:test";
import assert from "node:assert/strict";
import { providerSnapshotForAccount } from "./providerSnapshot";
import { buildConnectedDataset, aggregatePoints } from "./analyticsModel";
import { customPeriodPoints, groupPoints } from "./analyticsWorkbench";
import type { ConnectedAccount } from "../types";
const source = {
  connectionId: "fixture",
  provider: "youtube",
  from: "2026-11-01",
  to: "2026-11-30",
  metrics: { views: 9000, followers: 12 },
  updatedAt: "2026-12-04T12:00:00Z",
};
test("YouTube lifetime views never masquerade as period views and followers use observation date", () => {
  const snapshot = providerSnapshotForAccount(source);
  assert.equal(snapshot.points.length, 1);
  assert.equal(snapshot.points[0].followers, 12);
  assert.equal(snapshot.points[0].views, undefined);
  assert.match(snapshot.points[0].date, /2026-12-04/);
  assert.ok(snapshot.unavailableMetrics?.includes("views"));
});
test("provider period totals cannot be sliced into another filter or plotted as daily data", () => {
  const analytics = providerSnapshotForAccount({
    ...source,
    provider: "instagram",
    updatedAt: "2026-11-30T12:00:00Z",
    metrics: { reach: 100, views: 0 },
  });
  const account = {
    id: "fixture",
    platform: "instagram",
    connected: true,
    connectionStatus: "connected",
    analytics,
  } as ConnectedAccount;
  const networks = buildConnectedDataset([account], [])!.networks;
  const full = customPeriodPoints(networks, "2026-11-01", "2026-11-30");
  assert.equal(aggregatePoints(full).reach, 100);
  assert.equal(aggregatePoints(full).views, 0);
  const subset = customPeriodPoints(networks, "2026-11-20", "2026-11-30");
  assert.equal(aggregatePoints(subset).reach, null);
  assert.deepEqual(groupPoints(full, "daily"), []);
});

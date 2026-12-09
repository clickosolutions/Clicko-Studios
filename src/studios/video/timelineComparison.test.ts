import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clampComparisonFrame, comparisonPending, frameFromPreview, previewSeconds, type TimelineComparison,
} from "./timelineComparison";

const comparison: TimelineComparison = {
  comparisonId: "pair", expectedRevision: 4, startFrame: 180, endFrame: 360,
  frameRate: { numerator: 30000, denominator: 1001 },
  sides: { A: { jobId: "a", status: "succeeded" }, B: { jobId: "b", status: "running" } },
};

test("both sides use the absolute start and exclusive end of the same fractional-rate window", () => {
  assert.equal(previewSeconds(comparison, 180), 0);
  assert.equal(previewSeconds(comparison, 210), 1.001);
  assert.equal(frameFromPreview(comparison, previewSeconds(comparison, 233)), 233);
  assert.equal(frameFromPreview(comparison, 1.0009), 209);
  assert.equal(frameFromPreview(comparison, Infinity), 180);
  assert.equal(clampComparisonFrame(comparison, 360), 359);
});

test("poll only when there is a submitted job that can still complete", () => {
  assert.equal(comparisonPending(comparison), true);
  assert.equal(comparisonPending({ ...comparison, sides: { A: comparison.sides.A } }), false);
  assert.equal(comparisonPending({ ...comparison, sides: { B: { jobId: "b", status: "failed" } } }), false);
});

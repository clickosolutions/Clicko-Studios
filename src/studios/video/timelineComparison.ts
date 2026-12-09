export type ComparisonSide = "A" | "B";

export type ComparisonJob = {
  jobId: string;
  status: string;
  result?: { assetId?: string; voiceAssetId?: string; waveform?: number[]; warnings?: unknown[] } | null;
};

export type TimelineComparison = {
  comparisonId: string;
  expectedRevision: number;
  startFrame: number;
  endFrame: number;
  frameRate: { numerator: number; denominator: number };
  sides: Partial<Record<ComparisonSide, ComparisonJob>>;
};

export const comparisonSides: readonly ComparisonSide[] = ["A", "B"];

export function comparisonPending(comparison: TimelineComparison) {
  return comparisonSides.some(side => ["queued", "running", "cancel_requested"].includes(comparison.sides[side]?.status ?? ""));
}

export function clampComparisonFrame(comparison: TimelineComparison, frame: number) {
  return Math.min(comparison.endFrame - 1, Math.max(comparison.startFrame, frame));
}

export function previewSeconds(comparison: TimelineComparison, absoluteFrame: number) {
  const { denominator, numerator } = comparison.frameRate;
  return (clampComparisonFrame(comparison, absoluteFrame) - comparison.startFrame) * denominator / numerator;
}

export function frameFromPreview(comparison: TimelineComparison, localSeconds: number) {
  const { numerator, denominator } = comparison.frameRate;
  if (!Number.isFinite(localSeconds)) return comparison.startFrame;
  // Browser media timestamps are rounded to microseconds at an exact frame boundary.
  return clampComparisonFrame(comparison, comparison.startFrame + Math.floor((localSeconds + 0.000001) * numerator / denominator));
}

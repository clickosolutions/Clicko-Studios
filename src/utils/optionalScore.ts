/** An absent quality assessment is unavailable, never an invented high score. */
export function providedQualityScore(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? value : undefined;
}

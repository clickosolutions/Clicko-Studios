import type { SocialAnalytics, SocialMetrics } from './types';
import { SocialIntegrationError } from './errors';

export function profileAnalytics(range: { from: string; to: string }, expected: string, actual: unknown,
  profile: Record<string, unknown> | undefined, followersKey: string, extra: string[] = []) {
  const providerMetrics: Record<string, number> = {};
  for (const key of [followersKey, ...extra]) {
    const value = profile?.[key];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) providerMetrics[key] = value;
  }
  if (!expected || actual !== expected || providerMetrics[followersKey] === undefined) {
    throw new SocialIntegrationError('SOCIAL_ANALYTICS_UNAVAILABLE', 502, 'Não foi possível confirmar as métricas desta conta.');
  }
  return normalizeSocialAnalytics({ ...range, providerMetrics, mapping: { followers: followersKey },
    rawMetadata: { aggregation: 'profile_snapshot' } });
}

const commonMetricKeys = ['followers', 'reach', 'impressions', 'views', 'likes', 'comments', 'shares', 'saves', 'clicks', 'engagements'] as const satisfies ReadonlyArray<keyof SocialMetrics>;

export function normalizeSocialAnalytics(input: { from: string; to: string; providerMetrics: Record<string, number>; mapping: Partial<Record<keyof SocialMetrics, string>>; rawMetadata?: SocialAnalytics['rawMetadata']; nextCursor?: string }): SocialAnalytics {
  const metrics: SocialMetrics = {};
  for (const key of commonMetricKeys) {
    const providerKey = input.mapping[key];
    const value = providerKey ? input.providerMetrics[providerKey] : undefined;
    if (typeof value === 'number' && Number.isFinite(value)) metrics[key] = value;
  }
  return { from: input.from, to: input.to, metrics, providerMetrics: { ...input.providerMetrics }, rawMetadata: input.rawMetadata, nextCursor: input.nextCursor };
}

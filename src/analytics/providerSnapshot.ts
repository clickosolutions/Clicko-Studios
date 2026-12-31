import type { ConnectedAnalyticsSnapshot } from '../types';

export type ProviderAnalyticsSnapshot = {
  connectionId: string;
  provider: string;
  from: string;
  to: string;
  metrics: Record<string, number>;
  updatedAt: string;
};

/** Official provider totals for a period. Missing metrics stay absent. */
export function providerSnapshotForAccount(snapshot: ProviderAnalyticsSnapshot): ConnectedAnalyticsSnapshot {
  const value = (key: string) => Number.isFinite(snapshot.metrics[key]) ? snapshot.metrics[key] : undefined;
  return {
    source: 'provider-api', dataStatus: 'available', updatedAt: snapshot.updatedAt, refreshIntervalMinutes: 60,
    points: [{ date: snapshot.updatedAt, followers: value('followers'), reach: value('reach'), impressions: value('impressions'),
      views: value('views'), likes: value('likes'), comments: value('comments'), shares: value('shares'), saves: value('saves'),
      clicks: value('clicks'), engagements: value('engagements') }],
    unavailableMetrics: ['followers', 'reach', 'impressions', 'views', 'likes', 'comments', 'shares', 'saves', 'clicks', 'engagements']
      .filter(key => value(key) === undefined),
  };
}

/** Counters are observations, not additive daily gains. Keep the latest channel view total only. */
export function providerHistory(snapshots: ProviderAnalyticsSnapshot[]): ConnectedAnalyticsSnapshot {
  const [latest, ...older] = [...snapshots].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const result = providerSnapshotForAccount(latest);
  const days = new Set([new Date(latest.updatedAt).toDateString()]);
  for (const item of older) {
    if (item.connectionId !== latest.connectionId || !Number.isFinite(item.metrics.followers)) continue;
    const day = new Date(item.updatedAt).toDateString();
    if (days.has(day)) continue;
    days.add(day);
    result.points.push({ date: item.updatedAt, followers: item.metrics.followers });
  }
  result.points.reverse();
  return result;
}

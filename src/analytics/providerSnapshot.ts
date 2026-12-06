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
  const cumulative = snapshot.provider === 'youtube' || snapshot.provider === 'x';
  const observedDay = Number.isFinite(Date.parse(snapshot.updatedAt)) ? snapshot.updatedAt.slice(0,10) : undefined;
  const unavailable = (key:string) => key !== 'followers' && cumulative ? undefined : value(key);
  return {
    source: 'provider-api', dataStatus: 'available', updatedAt: snapshot.updatedAt, refreshIntervalMinutes: 60,
    points: [
      ...(!cumulative ? [{date:snapshot.to+'T12:00:00',coverage:{from:snapshot.from,to:snapshot.to},reach:value('reach'),impressions:value('impressions'),views:value('views'),likes:value('likes'),comments:value('comments'),shares:value('shares'),saves:value('saves'),clicks:value('clicks'),engagements:value('engagements')}] : []),
      ...(observedDay && value('followers') !== undefined ? [{date:observedDay+'T12:00:00',followers:value('followers')}] : []),
    ],
    unavailableMetrics: ['followers', 'reach', 'impressions', 'views', 'likes', 'comments', 'shares', 'saves', 'clicks', 'engagements']
      .filter(key => unavailable(key) === undefined),
  };
}

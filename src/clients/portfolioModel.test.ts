import test from 'node:test';
import assert from 'node:assert/strict';
import { resourcesForClient, needsClientReview, isUpcomingPlan } from './portfolioModel';

test('client portfolio never assigns unclaimed records or another workspace to its first client', () => {
  const rows = [
    { id: 'owned', workspaceId: 'w', clientId: 'a' },
    { id: 'unknown', workspaceId: 'w' },
    { id: 'other-client', workspaceId: 'w', clientId: 'b' },
    { id: 'foreign', workspaceId: 'other', clientId: 'a' },
  ];
  assert.deepEqual(resourcesForClient(rows, 'w', 'a').map(row => row.id), ['owned']);
});

test('actual approval decisions override stale drafts and elapsed or published plans are not upcoming', () => {
  assert.equal(needsClientReview({ status: 'pending_approval' }, { stage: 'approved' }), false);
  assert.equal(needsClientReview({ status: 'draft' }, { stage: 'in_review' }), true);
  assert.equal(needsClientReview({ status: 'pending_approval' }), true);
  const now = Date.parse('2026-12-05T12:00:00Z');
  assert.equal(isUpcomingPlan({ status: 'scheduled', scheduledAt: '2026-12-06T12:00:00Z' }, now), true);
  for (const row of [
    { status: 'published', scheduledAt: '2026-12-06T12:00:00Z' },
    { status: 'approved', scheduledAt: '2026-12-06T12:00:00Z' },
    { status: 'scheduled', scheduledAt: '2026-08-02T12:00:00Z' },
    { status: 'scheduled', scheduledAt: 'invalid' },
  ]) assert.equal(isUpcomingPlan(row, now), false);
});

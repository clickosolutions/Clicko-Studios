import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSocialPilot } from './check-social-pilot.mjs';

const origin = 'https://pilot.example';
const fixtures = path => {
  if (path === '/api/health') return Response.json({ status: 'ok' });
  if (path === '/api/ready') return Response.json({ status: 'ready', studios: 'ready' });
  return Response.json({ error: 'sign in' }, { status: 401 });
};

test('pilot checks stay read-only and verify authentication boundaries', async () => {
  const results = await checkSocialPilot(origin, async (url, options) => {
    assert.equal(url.origin, origin);
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers, undefined);
    return fixtures(url.pathname);
  });
  assert.equal(results.length, 6);
  assert.ok(results.every(result => result.ok));
});

test('healthy front door does not mask trial, exposed data or SPA fallbacks', async () => {
  const results = await checkSocialPilot(origin, async url => {
    if (url.pathname === '/api/ready') return Response.json({ studios: 'unavailable' }, { status: 503 });
    if (url.pathname.endsWith('/scheduled')) return Response.json({ publications: [] });
    if (url.pathname.endsWith('/snapshots')) return new Response('<html></html>', { status: 401 });
    return fixtures(url.pathname);
  });
  assert.deepEqual(results.filter(result => !result.ok).map(result => result.route), [
    '/api/ready', '/api/integrations/publications/scheduled', '/api/integrations/analytics/snapshots',
  ]);
});

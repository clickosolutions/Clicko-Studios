import { pinterestProvider } from './integrations/providers/pinterest';
import { linkedinProvider } from './integrations/providers/linkedin';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import express from 'express';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assertScheduledPublisher, createGovernanceRouter } from './governance';
import { createIntegrationsRouter, createSocialRepository, socialIntegrationReadiness, closeSocialIntegrationRepository, readKlicAnalytics, readKlicConnections, readKlicScheduledPublications, runDueScheduledPublications } from './integrations';
import { createTokenCipher } from './integrations/crypto';
import { providerJson } from './integrations/http';
import { socialProviderRegistry } from './integrations/providers/registry';
import { SocialIntegrationRepository } from './integrations/repository';
import { validatePublishRequest } from './integrations/publishing';
import { emptyCapabilities, type StoredSocialConnection } from './integrations/types';
import { verifySocialWebhookChallenge, verifySocialWebhookSignature } from './integrations/webhooks';

test('handoff checks storage before mounting the router and reuses that store', async t => {
  const repository = createSocialRepository({dataFile:null});
  const health = await repository.health();
  await assert.rejects(socialIntegrationReadiness(), /SOCIAL_REPOSITORY_NOT_INITIALIZED/);
  createIntegrationsRouter({repository, schedulerIntervalMs:0});
  t.after(closeSocialIntegrationRepository);
  assert.deepEqual(await socialIntegrationReadiness(), health);
});

test('connection preview cannot start or reuse a publisher from a previous router', async t => {
  const previous = process.env.CLICKO_YOUTUBE_TRIAL;
  t.after(async () => {
    if (previous === undefined) delete process.env.CLICKO_YOUTUBE_TRIAL;
    else process.env.CLICKO_YOUTUBE_TRIAL = previous;
    await closeSocialIntegrationRepository();
  });
  const repository = new SocialIntegrationRepository(null);
  const recovery = t.mock.method(repository, 'recoverStalePublishing');
  const options = {repository, schedulerIntervalMs:0};
  process.env.CLICKO_YOUTUBE_TRIAL = 'false';
  createIntegrationsRouter(options);
  await runDueScheduledPublications();
  assert.equal(recovery.mock.callCount(), 1);
  process.env.CLICKO_YOUTUBE_TRIAL = 'true';
  createIntegrationsRouter(options);
  await runDueScheduledPublications();
  assert.equal(recovery.mock.callCount(), 1);
  process.env.CLICKO_YOUTUBE_TRIAL = 'false';
  createIntegrationsRouter(options);
  await runDueScheduledPublications();
  assert.equal(recovery.mock.callCount(), 2);
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('social integrations refuse publicly served token storage locations', () => {
  for (const folder of ['public', 'dist']) {
    assert.throws(
      () => createIntegrationsRouter({ dataFile: path.resolve(folder, 'social-integrations.json') }),
      /SOCIAL_STORE_PUBLIC_PATH/,
    );
  }
});

for (const paused of ['linkedin', 'pinterest'] as const) test(`suspended ${paused} connections and legacy jobs stay dormant without deleting records`, () => {
  const repository = new SocialIntegrationRepository(null);
  const owner = { ownerType: 'workspace' as const, ownerId: 'ws-paused' };
  const now = '2026-01-01T00:00:00.000Z';
  const account = repository.upsert({ ...owner, provider: paused, providerAccountId: 'profile', displayName: 'Profile',
    accessTokenEncrypted: 'encrypted', scopes: [], status: 'connected', capabilities: emptyCapabilities(), providerMetadata: {} }, now);
  for (const provider of [paused, undefined] as const) {
    const input = { provider, connectionId: account.id, contentId: provider ?? 'legacy', scheduledAt: now,
      request: { kind: 'text' as const, text: 'Draft' } };
    const job = repository.schedule(owner, input, now);
    assert.ok(job);
    assert.deepEqual(repository.claimDue(now), []);
    assert.deepEqual(repository.schedule(owner, input, now), job);
  }
  assert.deepEqual(repository.list(owner), []);
  assert.deepEqual(repository.listScheduled(owner), []);
});

test('stale claimed publication becomes indeterminate without a second provider attempt', () => {
  const repository = new SocialIntegrationRepository(null);
  const owner = { ownerType: 'workspace' as const, ownerId: 'ws-scheduler-test' };
  const created = repository.upsert({ ...owner, provider: 'tiktok', providerAccountId: 'account-1', displayName: 'Account',
    accessTokenEncrypted: 'encrypted', scopes: [], status: 'connected', capabilities: emptyCapabilities(), providerMetadata: {} }, '2026-01-01T00:00:00.000Z');
  const job = repository.schedule(owner, { connectionId: created.id, contentId: 'content-one', scheduledAt: '2026-01-01T01:00:00.000Z',
    request: { kind: 'video', text: 'Scheduled', mediaUrls: ['https://example.test/video.mp4'], userConsentConfirmed: true } }, '2026-01-01T00:00:00.000Z');
  assert.ok(job);
  assert.equal(repository.claimDue('2026-01-01T01:00:00.000Z').length, 1);
  assert.equal(repository.claimDue('2026-01-01T01:01:00.000Z').length, 0);
  assert.equal(repository.recoverStalePublishing('2026-01-01T00:59:00.000Z').length, 0);
  assert.equal(repository.recoverStalePublishing('2026-01-01T01:11:00.000Z', '2026-01-01T01:11:00.000Z')[0].status, 'indeterminate');
  assert.equal(repository.claimDue('2026-01-01T02:00:00.000Z').length, 0);
});

test('confirmed scheduled publications remain in owner history and cannot be cancelled', () => {
  const repository = new SocialIntegrationRepository(null);
  const owner = { ownerType: 'workspace' as const, ownerId: 'ws-history-a' };
  const other = { ownerType: 'workspace' as const, ownerId: 'ws-history-b' };
  const connection = repository.upsert({ ...owner, provider: 'tiktok', providerAccountId: 'account-history', displayName: 'Account',
    accessTokenEncrypted: 'encrypted', scopes: [], status: 'connected', capabilities: emptyCapabilities(), providerMetadata: {} }, '2026-01-01T00:00:00.000Z');
  const job = repository.schedule(owner, { connectionId: connection.id, contentId: 'content-history', scheduledAt: '2026-01-01T01:00:00.000Z',
    request: { kind: 'video', text: 'Publicado', mediaUrls: ['https://example.test/video.mp4'], userConsentConfirmed: true } }, '2026-01-01T00:00:00.000Z');
  assert.ok(job);
  assert.equal(repository.claimDue('2026-01-01T01:00:00.000Z').length, 1);
  assert.equal(repository.listScheduled(owner)[0].status, 'publishing');
  repository.updateScheduled(owner, job.id, { status: 'published', providerPostId: 'provider-history-1' }, '2026-01-01T01:00:30.000Z');
  assert.equal(repository.listScheduled(owner)[0].status, 'published');
  assert.equal(repository.listScheduled(owner)[0].providerPostId, 'provider-history-1');
  assert.equal(repository.listScheduled(other).length, 0);
  assert.equal(repository.cancelScheduled(owner, job.id), undefined);
  assert.equal(repository.rescheduleScheduled(owner, job.id, '2026-01-02T01:00:00.000Z'), undefined);
});

test('social OAuth persists encrypted tokens, isolates owners, refreshes, validates, deduplicates and revokes', async t => {
  const previous = new Map(['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REDIRECT_URI', 'SOCIAL_TOKEN_ENCRYPTION_KEY', 'PUBLIC_APP_URL', 'APP_URL'].map(key => [key, process.env[key]]));
  process.env.TIKTOK_CLIENT_KEY = 'test-client';
  process.env.TIKTOK_CLIENT_SECRET = 'test-secret';
  process.env.TIKTOK_REDIRECT_URI = 'http://localhost/api/integrations/oauth/callback';
  process.env.SOCIAL_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64url');
  delete process.env.PUBLIC_APP_URL;
  delete process.env.APP_URL;
  t.after(() => previous.forEach((value, key) => value === undefined ? delete process.env[key] : process.env[key] = value));

  let currentTime = Date.now();
  let revoked = false;
  let rejectNextProfile = false;
  let refreshes = 0;
  let revocations = 0;
  let publications = 0;
  let publicationRateLimited = false;
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/v2/oauth/token/')) {
      const body = new URLSearchParams(String(init?.body || ''));
      if (body.get('grant_type') === 'refresh_token') {
        refreshes += 1;
        return json({ access_token: 'access-two', refresh_token: 'refresh-two', expires_in: 86400, refresh_expires_in: 31536000, scope: 'user.info.basic,video.list,video.publish,user.info.stats' });
      }
      return json({ access_token: 'access-one', refresh_token: 'refresh-one', expires_in: 60, refresh_expires_in: 31536000, scope: 'user.info.basic,video.list,video.publish' });
    }
    if (url.includes('/v2/oauth/revoke/')) { revocations += 1; return json({}); }
    if (url.includes('/v2/post/publish/creator_info/query/')) return json({ data: { privacy_level_options: ['SELF_ONLY'], max_video_post_duration_sec: 600 } });
    if (url.includes('/v2/post/publish/status/fetch/')) return json({ data: { status: 'PUBLISH_COMPLETE' } });
    if (url.includes('/v2/post/publish/video/init/')) { publications += 1; return publicationRateLimited
      ? json({ error: { code: 'rate_limit_exceeded' } }, 429) : json({ data: { publish_id: 'tt-post-1' } }); }
    if (url.includes('/v2/video/list/')) return json({error:{code:'ok'},data:{videos:[
      {id:'tt-post',title:'Amostra',create_time:Math.floor(currentTime/1000),like_count:0,comment_count:3}
    ]}});
    if (url.includes('/v2/user/info/') && url.includes('follower_count')) return json({ data: { user: { open_id: 'tt-account-1', follower_count: 0 } } });
    if (url.includes('/v2/user/info/')) assert.equal(new URL(url).searchParams.get('fields'), 'open_id,display_name,avatar_url');
    if (url.includes('/v2/user/info/') && rejectNextProfile) {
      rejectNextProfile = false;
      return json({ error: { code: 'invalid_token' } }, 401);
    }
    if (url.includes('/v2/user/info/')) return revoked ? json({ error: { code: 'invalid_token' } }, 401) : json({ error: { code: 'ok', message: '' }, data: { user: { open_id: 'tt-account-1', username: 'clicko', display_name: 'Clicko TikTok', avatar_url: 'https://example.test/avatar.png' } } });
    return json({ error: { code: 'unexpected_request' } }, 400);
  }) as typeof fetch;

  const directory = mkdtempSync(path.join(tmpdir(), 'clicko-social-'));
  const dataFile = path.join(directory, 'social.json');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const app = express();
  app.use(express.json());
  app.use('/api/governance', createGovernanceRouter({ dataFile: null }));
  app.use('/api/integrations', createIntegrationsRouter({ dataFile, fetch: fetcher, now: () => currentTime }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/integrations`;
  const company = { 'x-workspace-id': 'ws-1', 'x-user-id': 'usr-master', 'Content-Type': 'application/json' };
  const personal = { 'x-workspace-id': 'ws-personal', 'x-user-id': 'usr-master-personal', 'Content-Type': 'application/json' };
  const request = (route: string, init: RequestInit = {}) => fetch(base + route, { ...init, headers: { ...company, ...init.headers }, redirect: 'manual' });
  const beginOAuth = async (body = '{}') => {
    const response = await request('/tiktok/authorize', { method: 'POST', body });
    return { data: await response.json(), cookie: String(response.headers.get('set-cookie') || '').split(';')[0] };
  };

  assert.equal((await fetch(base + '/connections')).status, 401);
  assert.equal((await fetch(base + '/oauth/callback?state=invalid', { redirect: 'manual' })).status, 400);
  process.env.PUBLIC_APP_URL = 'https://other.example.test';
  assert.equal((await request('/tiktok/authorize', { method: 'POST', body: '{}' })).status, 503);
  delete process.env.PUBLIC_APP_URL;
  const providers = await (await request('/providers')).json();
  assert.equal(providers.providers.find((item: { id: string }) => item.id === 'tiktok').configured, true);
  assert.equal(providers.providers.some((item: { id: string }) => item.id === 'linkedin'), false);
  assert.equal((await request('/linkedin/authorize', { method:'POST', body:'{}' })).status, 404);
  assert.equal(providers.providers.some((item: { id: string }) => item.id === 'pinterest'), false);
  assert.equal((await request('/pinterest/authorize', { method:'POST', body:'{}' })).status, 404);

  const begin = await beginOAuth(JSON.stringify({ returnTo: '//outside.example' }));
  const authorization = new URL(begin.data.authorizationUrl);
  const state = authorization.searchParams.get('state')!;
  assert.equal(authorization.origin, 'https://www.tiktok.com');
  assert.equal(authorization.searchParams.get('client_secret'), null);
  assert.equal((await fetch(`${base}/oauth/callback?state=${encodeURIComponent(state)}&code=stolen`, { redirect: 'manual', headers: { Cookie: 'clicko_social_oauth=wrong-browser' } })).status, 400);
  const callback = await fetch(`${base}/oauth/callback?state=${encodeURIComponent(state)}&code=valid-code`, { redirect: 'manual', headers: { Cookie: begin.cookie } });
  assert.equal(callback.status, 302);
  assert.match(callback.headers.get('location') || '', /\/connected-accounts\?integration=tiktok&status=connected/);
  assert.equal((await fetch(`${base}/oauth/callback?state=${encodeURIComponent(state)}&code=replay`, { redirect: 'manual' })).status, 400);

  let connections = await (await request('/connections')).json();
  assert.equal(connections.connections.length, 1);
  assert.equal(connections.connections[0].providerAccountId, 'tt-account-1');
  assert.equal('accessTokenEncrypted' in connections.connections[0], false);
  assert.equal('refreshTokenEncrypted' in connections.connections[0], false);
  assert.equal((await (await fetch(base + '/connections', { headers: personal })).json()).connections.length, 0);
  const stored = readFileSync(dataFile, 'utf8');
  for (const secret of ['access-one', 'refresh-one', 'test-secret']) assert.equal(stored.includes(secret), false);
  assert.equal(new SocialIntegrationRepository(dataFile).list({ ownerType: 'workspace', ownerId: 'ws-1' }).length, 1);

  const duplicateBegin = await beginOAuth();
  const duplicateState = new URL(duplicateBegin.data.authorizationUrl).searchParams.get('state')!;
  assert.equal((await fetch(`${base}/oauth/callback?state=${encodeURIComponent(duplicateState)}&code=valid-code`, { redirect: 'manual', headers: { Cookie: duplicateBegin.cookie } })).status, 302);
  connections = await (await request('/connections')).json();
  assert.equal(connections.connections.length, 1);

  currentTime += 120_000;
  assert.equal((await (await request('/connections')).json()).connections[0].status, 'expired');
  const status = await (await request('/tiktok/status')).json();
  assert.equal(status.connected, true);
  assert.equal(refreshes, 1);
  assert.equal(readFileSync(dataFile, 'utf8').includes('access-two'), false);
  assert.equal((await (await request('/tiktok/test', { method: 'POST', body: '{}' })).json()).healthy, true);

  process.env.APP_URL = `http://localhost:${new URL(base).port}`;
  assert.equal((await request('/tiktok/test', { method: 'POST', body: '{}', headers: { Origin: `http://127.0.0.1:${new URL(base).port}` } })).status, 200);
  assert.equal((await request('/tiktok/test', { method: 'POST', body: '{}', headers: { Origin: 'https://cross-site.example.test' } })).status, 403);
  delete process.env.APP_URL;

  connections = await (await request('/connections')).json();
  const connectionId = connections.connections[0].id;
  const governanceBase = base.replace('/api/integrations', '/api/governance');
  const inviteRestrictedMember = async (role: 'creative' | 'social_media', email: string) => {
    const invitationResponse = await fetch(`${governanceBase}/invites`, {
      method: 'POST', headers: company,
      body: JSON.stringify({ name: `Integration ${role}`, email, role, reserveSeat: true, modules: ['connected-accounts'] }),
    });
    assert.equal(invitationResponse.status, 201);
    const invitation = await invitationResponse.json();
    assert.equal((await fetch(`${governanceBase}/invites/accept`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: invitation.developmentInviteToken, password: 'ValidPass1' }),
    })).status, 200);
    return { 'x-workspace-id': 'ws-1', 'x-user-id': invitation.id, 'Content-Type': 'application/json' };
  };
  const creativeMember = await inviteRestrictedMember('creative', 'creative-integrations@example.test');
  const socialMember = await inviteRestrictedMember('social_media', 'social-integrations@example.test');
  assert.equal((await fetch(`${base}/tiktok/status`, { headers: creativeMember })).status, 403);
  assert.equal((await fetch(`${base}/tiktok/sync`, { method: 'POST', headers: creativeMember, body: '{}' })).status, 403);
  assert.equal((await fetch(`${base}/tiktok/status`, { headers: socialMember })).status, 200);
  assert.equal((await fetch(`${base}/tiktok/sync`, { method: 'POST', headers: socialMember, body: '{}' })).status, 403);
  for (const [id, name] of [['client-clicko', 'Clicko Studio'], ['client-vitalis', 'Vitalis']]) {
    assert.equal((await fetch(`${governanceBase}/clients/register`, { method: 'POST', headers: company, body: JSON.stringify({ id, name }) })).status, 201);
  }
  assert.equal((await request(`/connections/${connectionId}/client`, { method: 'PATCH', body: JSON.stringify({ clientId: 'client-unknown' }) })).status, 400);
  assert.equal((await fetch(`${base}/connections/${connectionId}/client`, { method: 'PATCH', headers: personal, body: JSON.stringify({ clientId: null }) })).status, 404);
  assert.equal((await request(`/connections/${connectionId}/client`, { method: 'PATCH', body: JSON.stringify({ clientId: 'client-clicko' }) })).status, 200);
  assert.equal((await (await request('/connections')).json()).connections[0].clientId, 'client-clicko');
  const reconnect = await beginOAuth();
  const reconnectState = new URL(reconnect.data.authorizationUrl).searchParams.get('state')!;
  assert.equal((await fetch(`${base}/oauth/callback?state=${encodeURIComponent(reconnectState)}&code=valid-code`, { redirect: 'manual', headers: { Cookie: reconnect.cookie } })).status, 302);
  const afterReconnect = (await (await request('/connections')).json()).connections;
  assert.equal(afterReconnect.length, 1);
  assert.equal(afterReconnect[0].id, connectionId);
  assert.equal(afterReconnect[0].clientId, 'client-clicko');
  assert.equal((await request('/connections/validate', { method: 'POST', body: JSON.stringify({ clientId: 'client-clicko', connectionIds: [connectionId] }) })).status, 200);
  assert.equal((await request('/connections/validate', { method: 'POST', body: JSON.stringify({ connectionIds: [connectionId] }) })).status, 409);
  assert.equal((await request('/connections/validate', { method: 'POST', body: JSON.stringify({ clientId: 'client-vitalis', connectionIds: [connectionId] }) })).status, 409);
  assert.equal((await fetch(`${base}/connections/validate`, { method: 'POST', headers: personal, body: JSON.stringify({ clientId: 'client-clicko', connectionIds: [connectionId] }) })).status, 400);
  assert.equal((await request('/connections/validate', { method: 'POST', body: JSON.stringify({ clientId: 'client-clicko', connectionIds: [connectionId], requireScheduling: true }) })).status, 200);
  assert.deepEqual((await (await request('/analytics/snapshots')).json()).snapshots, []);
  assert.deepEqual((await (await fetch(base + '/analytics/snapshots', { headers: personal })).json()).snapshots, []);
  assert.equal((await request('/tiktok/sync', { method: 'POST', body: JSON.stringify({ connectionId: 'social-other-workspace' }) })).status, 401);
  assert.equal((await request('/tiktok/test', { method: 'POST', body: JSON.stringify({ connectionId: 'not-visible' }) })).status, 401);
  const synced = await (await request('/tiktok/sync', { method: 'POST', body: JSON.stringify({ connectionId }) })).json();
  assert.equal(synced.selectedResources, 1);
  assert.equal(synced.analytics, undefined);
  const counters = await request(`/connections/${connectionId}/analytics?from=2020-01-01&to=2020-01-05`);
  assert.equal(counters.status, 200);
  const countersBody = await counters.json();
  assert.equal(countersBody.postStatus, 'available');
  const stats = countersBody.analytics;
  assert.equal(stats.to, new Date(currentTime).toISOString().slice(0, 10));
  assert.deepEqual(stats.metrics, { followers: 0 });
  const sampled = await readKlicAnalytics('ws-1','company','client-clicko');
  assert.equal(sampled.find(row => row.metric === 'publication')?.accountName, 'Clicko TikTok');
  assert.equal(JSON.stringify(await (await request('/analytics/snapshots')).json()).includes('tt-post'), false);
  assert.equal((await (await request('/analytics/snapshots')).json()).snapshots.length, 1);
  assert.deepEqual((await (await fetch(base + '/analytics/snapshots', { headers: personal })).json()).snapshots, []);
  assert.equal((await fetch(base + `/connections/${connectionId}/analytics`, { headers: personal })).status, 404);
  const publishBody = JSON.stringify({ kind: 'video', text: 'Publicação validada', mediaUrls: ['https://cdn.example.test/video.mp4'], userConsentConfirmed: true });
  assert.throws(() => assertScheduledPublisher('ws-1', 'inactive-or-removed', connectionId, 'client-clicko'));
  assert.deepEqual((await (await request(`/connections/${connectionId}/tiktok-privacy`)).json()).options, ['SELF_ONLY']);
  assert.notEqual((await fetch(base + `/connections/${connectionId}/tiktok-privacy`, { headers: personal })).status, 200);
  assert.equal((await request(`/connections/${connectionId}/publish`, { method: 'POST', headers: { 'Idempotency-Key': 'publish-other-client-001' }, body: JSON.stringify({ ...JSON.parse(publishBody), clientId: 'client-vitalis' }) })).status, 409);
  assert.equal((await request(`/connections/${connectionId}/publish`, { method: 'POST', headers: { 'Idempotency-Key': 'publish-missing-client-001' }, body: publishBody })).status, 409);
  const scopedPublishBody = JSON.stringify({ ...JSON.parse(publishBody), clientId: 'client-clicko' });
  const published = await (await request(`/connections/${connectionId}/publish`, { method: 'POST', headers: { 'Idempotency-Key': 'publish-operation-001' }, body: scopedPublishBody })).json();
  assert.equal(published.providerPostId, 'tt-post-1');
  assert.equal(published.replayed, false);
  const replayed = await (await request(`/connections/${connectionId}/publish`, { method: 'POST', headers: { 'Idempotency-Key': 'publish-operation-001' }, body: scopedPublishBody })).json();
  assert.equal(replayed.replayed, true);
  assert.equal(publications, 1);

  const contentId = 'post-scheduled-one';
  const approval = await (await fetch(`${governanceBase}/approvals`, { method: 'POST', headers: company,
    body: JSON.stringify({ contentId, title: 'Vídeo validado', copy: 'Texto', platform: 'tiktok', format: 'reels' }) })).json();
  const scheduledAt = new Date(currentTime + 60_000).toISOString();
  const scheduleBody = JSON.stringify({ contentId, title: 'Vídeo agendado', connectionId, clientId: 'client-clicko', scheduledAt,
    request: { kind: 'video', text: 'Vídeo autorizado', mediaUrls: ['https://cdn.example.test/video.mp4'], userConsentConfirmed: true } });
  assert.equal((await request('/publications/schedule', { method: 'POST', body: scheduleBody })).status, 409);
  assert.equal((await fetch(`${governanceBase}/approvals/${approval.id}/actions`, { method: 'POST', headers: company, body: JSON.stringify({ action: 'approve' }) })).status, 200);
  assert.equal((await request('/publications/schedule', { method: 'POST', body: JSON.stringify({ ...JSON.parse(scheduleBody), clientId: null }) })).status, 409);
  const cancelBody = JSON.stringify({ ...JSON.parse(scheduleBody), contentId: 'post-cancelled-one' });
  const cancelCreated = await request('/publications/schedule', { method: 'POST', body: cancelBody });
  assert.equal(cancelCreated.status, 201);
  const cancelId = (await cancelCreated.json()).publication.id;
  assert.equal((await request(`/publications/scheduled/${cancelId}`, { method: 'DELETE' })).status, 200);
  assert.equal((await request(`/publications/scheduled/${cancelId}`, { method: 'DELETE' })).status, 409);
  assert.equal((await request(`/publications/scheduled/${cancelId}`, { method: 'PATCH', body: JSON.stringify({ scheduledAt: new Date(currentTime + 120_000).toISOString() }) })).status, 409);
  assert.equal((await request('/publications/schedule', { method: 'POST', body: cancelBody })).status, 409);
  const scheduled = await request('/publications/schedule', { method: 'POST', body: scheduleBody });
  assert.equal(scheduled.status, 201);
  const scheduleId = (await scheduled.json()).publication.id;
  assert.equal((await request('/publications/schedule', { method: 'POST', body: scheduleBody })).status, 200);
  const reordered = JSON.parse(scheduleBody);
  reordered.request = Object.fromEntries(Object.entries(reordered.request).reverse());
  assert.equal((await request('/publications/schedule', { method: 'POST', body: JSON.stringify(reordered) })).status, 200);
  const rescheduledAt = new Date(currentTime + 120_000).toISOString();
  assert.equal((await request(`/publications/scheduled/${scheduleId}`, {method:'PATCH',body:JSON.stringify({scheduledAt:rescheduledAt.slice(0,-1)})})).status,400);
  assert.equal((await request(`/publications/scheduled/${scheduleId}`, { method: 'PATCH', body: JSON.stringify({ scheduledAt: new Date(currentTime - 1).toISOString() }) })).status, 400);
  assert.equal((await fetch(`${base}/publications/scheduled/${scheduleId}`, { method: 'PATCH', headers: personal, body: JSON.stringify({ scheduledAt: rescheduledAt }) })).status, 404);
  const rescheduled = await request(`/publications/scheduled/${scheduleId}`, { method: 'PATCH', body: JSON.stringify({ scheduledAt: rescheduledAt }) });
  assert.equal(rescheduled.status, 200);
  assert.equal((await rescheduled.json()).publication.scheduledAt, rescheduledAt);
  currentTime += 121_000;
  await runDueScheduledPublications();
  await runDueScheduledPublications();
  const jobs = (await (await request('/publications/scheduled')).json()).publications;
  assert.equal(jobs.find((job: { id: string }) => job.id === scheduleId).status, 'processing');
  assert.equal(jobs.find((job: { id: string }) => job.id === scheduleId).title, 'Vídeo agendado');
  assert.equal(jobs.find((job: { id: string }) => job.id === scheduleId).provider, 'tiktok');
  assert.equal(jobs.find((job: { id: string }) => job.id === scheduleId).scheduledAt, rescheduledAt);
  assert.equal((await request(`/publications/scheduled/${scheduleId}`, { method: 'PATCH', body: JSON.stringify({ scheduledAt: new Date(currentTime + 60_000).toISOString() }) })).status, 409);
  assert.equal(jobs.find((job: { id: string }) => job.id === cancelId).status, 'cancelled');
  assert.equal(publications, 2);
  const klicCalendar = await readKlicScheduledPublications('ws-1', 'company', 'client-clicko');
  assert.deepEqual(await readKlicScheduledPublications('ws-1', 'company', null, () => false), []);
  assert.equal(klicCalendar.find(record => record.publicationId === scheduleId)?.title, 'Vídeo agendado');
  assert.equal((await readKlicScheduledPublications('ws-1', 'company')).find(record => record.publicationId === scheduleId)?.clientId, null);
  assert.equal(JSON.stringify(klicCalendar).includes('access-two'), false);
  assert.deepEqual(await readKlicScheduledPublications('ws-1', 'personal', 'client-clicko'), []);
  assert.deepEqual(await readKlicScheduledPublications('ws-1', 'company', 'client-vitalis'), []);

  currentTime += 61_000;
  await Promise.all([runDueScheduledPublications(), runDueScheduledPublications()]);
  const confirmed = (await (await request('/publications/scheduled')).json()).publications;
  assert.equal(confirmed.find((job: { id: string }) => job.id === scheduleId).status, 'published');
  assert.equal(publications, 2);
  const failedAt = new Date(currentTime + 60_000).toISOString();
  const failureBody = JSON.stringify({ ...JSON.parse(scheduleBody), contentId: 'post-rate-limited-one', scheduledAt: failedAt });
  const failedCreated = await request('/publications/schedule', { method: 'POST', body: failureBody });
  assert.equal(failedCreated.status, 201);
  const failedId = (await failedCreated.json()).publication.id;
  publicationRateLimited = true;
  currentTime += 61_000;
  await runDueScheduledPublications();
  await runDueScheduledPublications();
  assert.equal(publications, 3);
  assert.equal((await (await request('/publications/scheduled')).json()).publications.find((job: { id: string }) => job.id === failedId).status, 'indeterminate');
  publicationRateLimited = false;

  const previousRefreshes = refreshes;
  rejectNextProfile = true;
  const recovered = await request('/tiktok/sync', { method: 'POST', body: JSON.stringify({ connectionId }) });
  assert.equal((await recovered.json()).status, 'synced');
  assert.equal(refreshes, previousRefreshes + 1);
  revoked = true;
  const failedSync = await request('/tiktok/sync', { method: 'POST', body: JSON.stringify({ connectionId }) });
  assert.equal(failedSync.ok, false);
  assert.equal(refreshes, previousRefreshes + 2, 'only one refresh allowed after an early rejection');
  assert.equal((await (await request('/connections')).json()).connections[0].status, 'authorization_revoked');
  const unhealthy = await (await request('/tiktok/test', { method: 'POST', body: '{}' })).json();
  assert.equal(unhealthy.healthy, false);
  assert.equal(unhealthy.results[0].status, 'authorization_revoked');
  revoked = false;
  const disconnected = await (await request('/tiktok/disconnect', { method: 'POST', body: '{}' })).json();
  assert.equal(disconnected.count, 1);
  assert.equal(revocations, 1);
  assert.equal((await (await request('/connections')).json()).connections.length, 0);

  const incompleteBegin = await beginOAuth();
  const incompleteState = new URL(incompleteBegin.data.authorizationUrl).searchParams.get('state')!;
  const incomplete = await fetch(`${base}/oauth/callback?state=${encodeURIComponent(incompleteState)}`, { redirect: 'manual', headers: { Cookie: incompleteBegin.cookie } });
  assert.equal(incomplete.status, 302);
  assert.match(incomplete.headers.get('location') || '', /status=error&reason=provider_error/);

  const expiredBegin = await beginOAuth();
  const expiredState = new URL(expiredBegin.data.authorizationUrl).searchParams.get('state')!;
  currentTime += 11 * 60_000;
  assert.equal((await fetch(`${base}/oauth/callback?state=${encodeURIComponent(expiredState)}&code=late`, { redirect: 'manual', headers: { Cookie: expiredBegin.cookie } })).status, 400);
});

test('Meta sync persists a verified profile and disconnect removes only the selected link, not the shared grant', async t => {
  const keys = ['META_APP_ID', 'META_APP_SECRET', 'META_REDIRECT_URI', 'SOCIAL_TOKEN_ENCRYPTION_KEY'];
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  t.after(() => previous.forEach((value, key) => value === undefined ? delete process.env[key] : process.env[key] = value));
  process.env.META_APP_ID = 'meta-test';
  process.env.META_APP_SECRET = 'test-secret';
  process.env.META_REDIRECT_URI = 'http://localhost/api/integrations/oauth/callback';
  process.env.SOCIAL_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 29).toString('base64url');
  const directory = mkdtempSync(path.join(tmpdir(), 'clicko-social-unlink-'));
  const filename = path.join(directory, 'accounts.json');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const repository = new SocialIntegrationRepository(filename);
  const owner = { ownerType: 'workspace' as const, ownerId: 'ws-1' };
  const shared = { ...owner, displayName: 'Antes', scopes: ['instagram_basic'], status: 'connected' as const,
    accessTokenEncrypted: createTokenCipher(process.env.SOCIAL_TOKEN_ENCRYPTION_KEY)!.encrypt('test-page-only'),
    capabilities: emptyCapabilities(), providerMetadata: {} };
  const page = repository.upsert({ ...shared, provider: 'facebook', providerAccountId: '11' });
  const ig = repository.upsert({ ...shared, provider: 'instagram', providerAccountId: '22' });
  const another = repository.upsert({ ...shared, provider: 'instagram', providerAccountId: '33' });
  let revoked = false;
  let calls = 0;
  const app = express();
  app.use(express.json());
  app.use('/api/governance', createGovernanceRouter({ dataFile: null }));
  app.use('/api/integrations', createIntegrationsRouter({ repository, fetch: async (input, init) => {
    calls++;
    assert.notEqual(init?.method, 'DELETE');
    assert.ok(new URL(String(input)).pathname.endsWith('/22'));
    return revoked ? json({ error: { type: 'OAuthException', code: 190 } }, 400) : json({ id: '22', username: 'after', name: 'Depois' });
  } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/integrations/instagram`;
  const request = (action: string, connectionId?: string) => fetch(base + '/' + action, { method: 'POST',
    headers: { 'x-workspace-id': 'ws-1', 'x-user-id': 'usr-master', 'Content-Type': 'application/json' }, body: JSON.stringify({ connectionId }) });
  const result = await (await request('sync', ig.id)).json();
  assert.equal(result.status, 'synced');
  const profile = new SocialIntegrationRepository(filename).list(owner, 'instagram')[0];
  assert.equal(profile.username, 'after');
  assert.equal(profile.lastSyncedAt, result.syncedAt);
  revoked = true;
  assert.equal((await (await request('sync', ig.id)).json()).code, 'SOCIAL_AUTHORIZATION_REVOKED');
  assert.equal(repository.list(owner, 'instagram')[0].status, 'authorization_revoked');
  assert.equal((await request('disconnect')).status, 400);
  assert.equal((await request('disconnect', '')).status, 400);
  assert.equal((await (await request('disconnect', page.id)).json()).count, 0);
  assert.deepEqual(await (await request('disconnect', ig.id)).json(), { disconnected: true, count: 1, revocation: 'local_only' });
  assert.equal((await (await request('disconnect', ig.id)).json()).count, 0);
  assert.equal(calls, 2);
  assert.deepEqual(new SocialIntegrationRepository(filename).list(owner).map(item => item.id).sort(), [page.id, another.id].sort());
});

test('Instagram reconnection requires the same actor, live Page grant, explicit confirmation and exact profile', async t => {
  const env = { META_APP_ID: 'test', META_APP_SECRET: 'test-secret', META_REDIRECT_URI: 'http://localhost/api/integrations/oauth/callback',
    SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 12).toString('base64url') };
  const previous = Object.keys(env).map(key => [key, process.env[key]] as const);
  t.after(() => { for (const [k, v] of previous) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  Object.assign(process.env, env);
  const directory = mkdtempSync(path.join(tmpdir(), 'clicko-reconnect-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'store.json');
  const repository = new SocialIntegrationRepository(file);
  const owner = { ownerType: 'workspace' as const, ownerId: 'ws-1' };
  const page = repository.upsert({ ...owner, actorId: 'usr-master', provider: 'facebook', providerAccountId: '12', accountType: 'page',
    status: 'connected', scopes: ['pages_show_list'], displayName: 'Página', capabilities: emptyCapabilities(),
    accessTokenEncrypted: createTokenCipher(env.SOCIAL_TOKEN_ENCRYPTION_KEY)!.encrypt('test-only-private'), providerMetadata: {} });
  let granted = true;
  const app = express();
  app.use(express.json());
  app.use('/api/governance', createGovernanceRouter({ dataFile: null }));
  app.use('/api/integrations', createIntegrationsRouter({ repository, fetch: async input => {
    const url = new URL(String(input));
    assert.equal(url.hostname, 'graph.facebook.com');
    if (url.pathname.endsWith('/debug_token')) return json({ data: { app_id: 'test', type: 'PAGE', is_valid: true, scopes: granted ? ['instagram_basic'] : [] } });
    assert.ok(url.pathname.endsWith('/me'));
    return json({ id: '12', instagram_business_account: { id: '34', username: 'perfil' } });
  } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/integrations/instagram/linked-profile`;
  const post = (values = {}, personal = false) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json',
    'x-workspace-id': personal ? 'ws-personal' : 'ws-1', 'x-user-id': personal ? 'usr-master-personal' : 'usr-master' },
    body: JSON.stringify({ connectionId: page.id, ...values }) });
  const confirm = { confirm: true, username: 'perfil', providerAccountId: '34' };
  assert.equal((await post(confirm, true)).status, 404);
  repository.update(page.id, owner, { actorId: 'other' });
  assert.equal((await post(confirm)).status, 404);
  const originalPage = repository.update(page.id, owner, { actorId: 'usr-master' });
  assert.equal((await (await post()).json()).profile.username, 'perfil');
  assert.equal((await post({ ...confirm, providerAccountId: '12' })).status, 409);
  granted = false;
  assert.equal((await (await post(confirm)).json()).profile, null);
  assert.equal(repository.list(owner, 'instagram').length, 0);
  granted = true;
  const saved = await post(confirm);
  assert.equal(saved.status, 201);
  assert.doesNotMatch(await saved.text(), /test-only-private|accessTokenEncrypted/);
  assert.equal((await (await post(confirm)).json()).profile, null);
  const persisted = new SocialIntegrationRepository(file);
  assert.deepEqual(persisted.list(owner, 'facebook'), [originalPage]);
  assert.deepEqual(persisted.list(owner, 'instagram').map(row => [row.providerAccountId, row.capabilities.canPublishImage]), [['34', false]]);
});

test('Instagram Login uses only the Instagram app and API, including sync and renewal after callback', async t => {
  const env = { INSTAGRAM_APP_ID: '123', INSTAGRAM_APP_SECRET: 'test-secret', INSTAGRAM_REDIRECT_URI: 'http://localhost/api/integrations/oauth/callback',
    SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 13).toString('base64url') };
  const previous = Object.keys(env).map(key => [key, process.env[key]] as const);
  t.after(() => { for (const [k, v] of previous) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  Object.assign(process.env, env);
  let refreshes = 0;
  const repository = new SocialIntegrationRepository(null);
  const app = express();
  app.use(express.json());
  app.use('/api/governance', createGovernanceRouter({ dataFile: null }));
  app.use('/api/integrations', createIntegrationsRouter({ repository, fetch: async (input, init) => {
    const url = new URL(String(input));
    if (url.href === 'https://api.instagram.com/oauth/access_token') {
      assert.equal((init?.body as FormData).get('client_id'), '123');
      return json({ data: [{ access_token: 'short-test', permissions: 'instagram_business_basic' }] });
    }
    assert.equal(url.hostname, 'graph.instagram.com');
    if (url.pathname === '/access_token') return json({ access_token: 'long-test', expires_in: 86400 * 5 });
    if (url.pathname === '/refresh_access_token') {
      refreshes++;
      assert.equal(url.searchParams.get('access_token'), 'long-test');
      return json({ access_token: 'fresh-test', expires_in: 86400 * 60 });
    }
    assert.ok(url.pathname.endsWith('/me'));
    assert.equal(new Headers(init?.headers).get('Authorization'), refreshes ? 'Bearer fresh-test' : 'Bearer long-test');
    return json({ id: '1234', user_id: '5678', username: 'profissional' });
  } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/integrations`;
  const headers = { 'Content-Type': 'application/json', 'x-workspace-id': 'ws-1', 'x-user-id': 'usr-master' };
  const start = await fetch(base + '/instagram/authorize', { method: 'POST', headers, body: '{}' });
  const login = new URL((await start.json()).authorizationUrl);
  assert.equal(login.hostname, 'www.instagram.com');
  assert.equal(login.searchParams.get('enable_fb_login'), 'false');
  assert.equal(login.searchParams.get('force_reauth'), 'true');
  assert.doesNotMatch(login.href, /pages_|test-secret|config_id/);
  const callback = await fetch(base + '/oauth/callback?code=test&state=' + login.searchParams.get('state'), {
    headers: { Cookie: start.headers.get('set-cookie')!.split(';')[0] }, redirect: 'manual' });
  assert.match(callback.headers.get('location') || '', /status=connected/);
  const ig = repository.list({ ownerType: 'workspace', ownerId: 'ws-1' }, 'instagram')[0];
  assert.equal(ig.providerAccountId, '5678');
  assert.equal(ig.capabilities.canPublishImage, false);
  const sync = await fetch(base + '/instagram/sync', { method: 'POST', headers, body: JSON.stringify({ connectionId: ig.id }) });
  assert.equal(sync.status, 200);
  assert.equal(refreshes, 1);
});

test('provider analytics snapshots remain scoped to the social account and feed KLIC with normalized metrics', async () => {
  const repository = new SocialIntegrationRepository(null);
  const owner = { ownerType: 'workspace' as const, ownerId: 'ws-1' };
  const connection = repository.upsert({ ...owner, provider: 'youtube', providerAccountId: 'channel-1', displayName: 'Canal 1',
    accessTokenEncrypted: 'encrypted-test-only', scopes: [], status: 'connected', capabilities: emptyCapabilities(), providerMetadata: {} });
  const snapshot = { connectionId: connection.id, provider: 'youtube' as const, from: '2026-09-01', to: '2026-09-30',
    metrics: { followers: 1250, views: 8400 }, updatedAt: '2026-10-01T00:00:00.000Z' };
  assert.equal(repository.upsertAnalyticsSnapshot(owner, snapshot)?.metrics.views, 8400);
  assert.equal(repository.listAnalyticsSnapshots({ ownerType: 'workspace', ownerId: 'ws-other' }).length, 0);
  assert.equal(repository.upsertAnalyticsSnapshot({ ownerType: 'workspace', ownerId: 'ws-other' }, snapshot), undefined);
  createIntegrationsRouter({ repository });
  const accountRecords = await readKlicConnections('ws-1', 'company');
  assert.equal(accountRecords.find(record => 'socialAccountId' in record && record.socialAccountId === connection.id)?.connected, true);
  assert.equal(JSON.stringify(accountRecords).includes('encrypted-test-only'), false);
  assert.equal((await readKlicConnections('ws-1', 'personal')).some(record => 'socialAccountId' in record && record.socialAccountId === connection.id), false);
  const records = await readKlicAnalytics('ws-1', 'company');
  assert.deepEqual(await readKlicAnalytics('ws-1', 'company', null, () => false), []);
  assert.equal(records[0].accountName, 'Canal 1');
  assert.deepEqual(records.map(record => [record.socialAccountId, record.metric, record.current]), [
    [connection.id, 'followers', 1250], [connection.id, 'views', 8400],
  ]);
  assert.deepEqual(await readKlicAnalytics('ws-other', 'company'), []);
  assert.deepEqual(await readKlicAnalytics('ws-1', 'company', 'client-other'), []);
  repository.upsertAnalyticsSnapshot(owner, {...snapshot,postSample:{clientId:null,accountId:'channel-1',
    posts:[{id:'v1',title:'Teste',publishedAt:snapshot.updatedAt,format:'video',views:0}]}});
  assert.equal((await readKlicAnalytics('ws-1','company')).at(-1)?.metric,'publication');
  assert.deepEqual(await readKlicAnalytics('ws-1','company',null,()=>false),[]);
  repository.update(connection.id, owner, { clientId: 'client-clicko' });
  assert.equal((await readKlicAnalytics('ws-1', 'company', 'client-clicko')).length, 2);
  assert.deepEqual(await readKlicAnalytics('ws-1', 'company', 'client-vitalis'), []);
  repository.remove(owner, 'youtube', [connection.id]);
  assert.deepEqual(repository.listAnalyticsSnapshots(owner), []);
});

test('Meta business login isolates free and paid configurations and reports missing permissions', async t => {
  const ids = ['META_FACEBOOK_FREE_CONFIG_ID', 'META_FACEBOOK_CONFIG_ID', 'META_INSTAGRAM_FREE_CONFIG_ID', 'META_INSTAGRAM_CONFIG_ID'];
  const saved = ids.map(key => process.env[key]);
  t.after(() => ids.forEach((key, i) => { if (saved[i] === undefined) delete process.env[key]; else process.env[key] = saved[i]; }));
  ids.forEach((key, i) => { process.env[key] = String(1000 + i); });
  const redirectUri = 'http://localhost/api/integrations/oauth/callback';
  const credentials = { clientId: 'app', clientSecret: 'test-only', redirectUri };
  for (const provider of ['facebook', 'instagram'] as const) {
    const adapter = socialProviderRegistry().get(provider)!;
    for (const connectionOnly of [true, false]) {
      const params = new URL(adapter.authorizationUrl({ credentials, redirectUri, state: 'state', connectionOnly })).searchParams;
      assert.equal(params.get('config_id'), String((provider === 'facebook' ? 1000 : 1002) + (connectionOnly ? 0 : 1)));
      assert.equal(params.has('scope'), false);
      assert.equal(params.get('state'), 'state');
    }
    const context = { credentials, signal: AbortSignal.timeout(1000), fetch: async () => { throw new Error('Unexpected fetch'); } };
    await assert.rejects(adapter.accounts(context, { accessToken: 'test-only', scopes: ['public_profile'] }), /META_PAGES_NOT_GRANTED/);
    if (provider === 'instagram') await assert.rejects(adapter.accounts(context, { accessToken: 'test-only', scopes: ['pages_show_list'] }), /META_INSTAGRAM_NOT_GRANTED/);
  }
});

test('Meta resolves only granted Pages on empty discovery and requires a matching Page and token', async () => {
  const credentials = { clientId: '123', clientSecret: 'fake-test', redirectUri: 'http://localhost' };
  const token = { accessToken: 'example-user', scopes: ['pages_show_list', 'instagram_basic'] };
  const grant = { is_valid: true, app_id: '123', type: 'USER', granular_scopes: [
    { scope: 'pages_show_list', target_ids: ['456', '456', '../other'] },
    { scope: 'other', target_ids: ['789'] },
  ] };
  const page = { id: '456', name: 'Test', access_token: 'example-page', instagram_business_account: { id: '999' } };
  const context = { credentials, signal: AbortSignal.timeout(5000), fetch: (async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, 'graph.facebook.com');
    if (url.pathname.endsWith('/me/accounts')) return json({ data: [] });
    if (url.pathname.endsWith('/debug_token')) {
      assert.equal(url.searchParams.get('input_token'), token.accessToken);
      assert.equal(url.href.includes(credentials.clientSecret), false);
      return json({ data: grant });
    }
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer example-user');
    assert.ok(url.pathname.endsWith('/456'));
    return json(page);
  }) as typeof fetch };
  const facebook = socialProviderRegistry().get('facebook')!;
  const instagram = socialProviderRegistry().get('instagram')!;
  assert.deepEqual((await facebook.accounts(context, token)).map(item => [item.id, item.accessToken]), [['456', 'example-page']]);
  assert.deepEqual((await instagram.accounts(context, token)).map(item => [item.id, item.metadata?.pageId]), [['999', '456']]);
  page.id = '789';
  await assert.rejects(facebook.accounts(context, token), /META_PAGE_ACCESS_MISSING/);
  page.id = '456';
  page.access_token = '';
  await assert.rejects(facebook.accounts(context, token), /META_PAGE_ACCESS_MISSING/);
  grant.granular_scopes = [];
  await assert.rejects(facebook.accounts(context, token), /META_NO_PAGE_TARGET/);
  grant.app_id = 'another-app';
  await assert.rejects(facebook.accounts(context, token), /SOCIAL_AUTHORIZATION_REVOKED/);
});

test('Instagram can discover a verified professional target without a saved Facebook connection or Page targets', async () => {
  const token = { accessToken: 'test-user', scopes: ['instagram_basic', 'pages_read_engagement', 'pages_show_list'] };
  const grant = { app_id: '123', type: 'USER', is_valid: true, granular_scopes: [
    { scope: 'instagram_basic', target_ids: ['77', '77', '../other', '78', '79'] },
    { scope: 'other', target_ids: ['80'] },
  ] };
  const context = { credentials: { clientId: '123', clientSecret: 'test', redirectUri: 'http://localhost' },
    signal: AbortSignal.timeout(3000), fetch: (async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.hostname, 'graph.facebook.com');
      if (url.pathname.endsWith('/me/accounts')) return json({ data: [] });
      if (url.pathname.endsWith('/debug_token')) return json({ data: grant });
      assert.equal(url.searchParams.get('ids'), '77,78,79');
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer test-user');
      return json({ '77': { id: '77', username: 'perfil', media_count: 0 },
        '78': { id: '78', username: 'not-ig' }, '79': { id: '80', username: 'wrong-id', media_count: 2 },
        '80': { id: '80', username: 'unexpected', media_count: 2 } });
    }) as typeof fetch };
  const adapter = socialProviderRegistry().get('instagram')!;
  const profiles = await adapter.accounts(context, token);
  assert.deepEqual(profiles.map(item => [item.id, item.username, item.accountType]), [['77', 'perfil', 'professional']]);
  assert.equal(profiles[0].metadata?.pageId, undefined);
  await assert.rejects(socialProviderRegistry().get('facebook')!.accounts(context, token), /META_NO_PAGE_TARGET/);
  await assert.rejects(adapter.accounts(context, { ...token, scopes: ['instagram_basic', 'pages_show_list'] }), /META_NO_PAGE_TARGET/);
  grant.app_id = 'other';
  await assert.rejects(adapter.accounts(context, token), /SOCIAL_AUTHORIZATION_REVOKED/);
  grant.app_id = '123';
  grant.granular_scopes = [];
  await assert.rejects(adapter.accounts(context, token), /META_NO_PAGE_TARGET/);
});

test('Instagram resolves incomplete Page listings with the current grant and never accepts a Page without a matching token', async () => {
  const adapter = socialProviderRegistry().get('instagram')!;
  const token = { accessToken: 'test-user', scopes: ['pages_show_list', 'instagram_basic', 'pages_read_engagement'] };
  let source = 'expanded';
  const page = { id: '123', access_token: 'page-test', instagram_business_account: { id: '789', username: 'sample' } };
  const context = { credentials: { clientId: '9', clientSecret: 'test', redirectUri: 'http://localhost' },
    signal: AbortSignal.timeout(5000), fetch: (async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/debug_token')) return json({ data: { is_valid: true, type: 'USER', app_id: '9',
        granular_scopes: source === 'grant' ? [{ scope: 'pages_read_engagement', target_ids: ['123', '../invalid'] }]
          : source === 'unreadable' ? [{ scope: 'instagram_basic', target_ids: ['789'] }] : [] } });
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer test-user');
      if (url.pathname.endsWith('/me/accounts')) {
        const minimal = url.searchParams.get('fields') === 'id';
        return json({ data: source === (minimal ? 'minimal' : 'expanded') ? [{ id: '123' }] : [] });
      }
      if (source === 'unreadable') return json({ error: { code: 10 } }, 403);
      assert.ok(url.pathname.endsWith('/123'));
      return json(page);
    }) as typeof fetch };
  for (source of ['expanded', 'minimal', 'grant']) {
    const results = await adapter.accounts(context, token);
    assert.deepEqual(results.map(p => [p.id, p.username, p.metadata?.pageId, p.accessToken]), [['789', 'sample', '123', 'page-test']]);
  }
  await assert.rejects(adapter.accounts(context, { ...token, scopes: ['pages_show_list', 'instagram_basic'] }), /META_NO_PAGE_TARGET/);
  page.id = '321';
  await assert.rejects(adapter.accounts(context, token), /META_PAGE_ACCESS_MISSING/);
  page.id = '123';
  page.access_token = '';
  await assert.rejects(adapter.accounts(context, token), /META_PAGE_ACCESS_MISSING/);
  source = 'unreadable';
  await assert.rejects(adapter.accounts(context, token), /META_INSTAGRAM_UNREADABLE/);
});

test('Meta Page hint requires matching live Page identity, app and grant on both networks', async () => {
  const token = { accessToken: 'user-test', scopes: ['pages_show_list', 'instagram_basic', 'pages_read_engagement'] };
  const user = { app_id: 'app', type: 'USER', is_valid: true, granular_scopes: [{ scope: 'pages_show_list', target_ids: [] as string[] }] };
  const grant = { app_id: 'app', type: 'PAGE', is_valid: true, scopes: ['instagram_basic'] };
  const page = { id: '1234567', access_token: 'page-test' };
  const profile = { id: '1234567', name: 'Page', instagram_business_account: { id: '7654321', username: 'sample' } };
  const context = { credentials: { clientId: 'app', clientSecret: 'test', redirectUri: 'http://localhost' },
    signal: AbortSignal.timeout(5000), metaPageHint: '1234567', fetch: (async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.hostname, 'graph.facebook.com');
      if (url.pathname.endsWith('/debug_token')) return json({ data: url.searchParams.get('input_token') === 'user-test' ? user : grant });
      if (url.pathname.endsWith('/1234567')) {
        assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer user-test');
        return json(page);
      }
      assert.ok(url.pathname.endsWith('/me'));
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer page-test');
      return json(profile);
    }) as typeof fetch };
  const fb = socialProviderRegistry().get('facebook')!;
  const ig = socialProviderRegistry().get('instagram')!;
  assert.deepEqual((await fb.accounts(context, token)).map(a => a.id), ['1234567']);
  assert.deepEqual((await ig.accounts(context, token)).map(a => a.id), ['7654321']);
  grant.scopes = [];
  await assert.rejects(ig.accounts(context, token), /META_INSTAGRAM_NOT_GRANTED/);
  grant.scopes = ['instagram_basic'];
  for (const provider of [fb, ig]) {
    const denied = () => assert.rejects(provider.accounts(context, token), /META_PAGE_ACCESS_MISSING/);
    user.granular_scopes[0].target_ids = ['99999'];
    await denied();
    user.granular_scopes[0].target_ids = [];
    grant.app_id = 'other';
    await denied();
    grant.app_id = 'app';
    profile.id = '99999';
    await denied();
    profile.id = '1234567';
    page.access_token = token.accessToken;
    await denied();
    page.access_token = 'page-test';
    await assert.rejects(provider.accounts({ ...context, metaPageHint: '../other' }, token), /META_PAGE_ACCESS_MISSING/);
  }
});

test('Free Instagram recovery returns only the verified Instagram for confirmation, not the Facebook Page', async t => {
  const env = { CLICKO_PAID_PLANS_ENABLED: 'true', META_APP_ID: '123', META_APP_SECRET: 'test-only', META_REDIRECT_URI: 'http://localhost/api/integrations/oauth/callback',
    META_FACEBOOK_FREE_CONFIG_ID: '444', META_INSTAGRAM_FREE_CONFIG_ID: '555', INSTAGRAM_APP_ID: '',
    AUTH_EMAIL_VERIFICATION_REQUIRED: 'false', PUBLIC_APP_URL: 'http://localhost', SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 10).toString('base64url') };
  const previous = Object.keys(env).map(key => [key, process.env[key]] as const);
  t.after(() => { for (const [k, v] of previous) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  Object.assign(process.env, env);
  const app = express();
  app.use(express.json());
  app.use('/api/governance', createGovernanceRouter({ dataFile: null }));
  let authorized = false;
  app.use('/api/integrations', createIntegrationsRouter({ dataFile: null, fetch: async input => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/oauth/access_token')) return json({ access_token: 'fake-test-only', expires_in: 3600 });
    if (url.pathname.endsWith('/me/permissions')) return json({ data: ['instagram_basic', 'pages_show_list', 'pages_read_engagement'].map(permission => ({ permission, status: 'granted' })) });
    if (url.pathname.endsWith('/me/accounts')) return json({ data: authorized ? [{ id: '44', name: 'Page', access_token: 'private-page-test',
      instagram_business_account: { id: '99', username: 'perfil' } }] : [] });
    if (url.pathname.endsWith('/debug_token')) return json({ data: { app_id: '123', type: 'USER', is_valid: true, granular_scopes: [] } });
    throw new Error('unexpected request');
  } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  const signup = await fetch(base + '/governance/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Recovery Test', email: 'ig-recovery@example.test', password: 'SenhaForte9', confirmation: 'SenhaForte9', termsAccepted: true, privacyAccepted: true }) });
  const headers = { 'Content-Type': 'application/json', Cookie: signup.headers.get('set-cookie')!.split(';')[0] };
  assert.equal((await fetch(base + '/governance/billing/free', { method: 'POST', headers, body: '{}' })).status, 200);
  for (const metaPageHint of ['../me', '1234?secret', ['1234567'], 1234567]) {
    const invalid = await fetch(base + '/integrations/instagram/authorize', { method: 'POST', headers, body: JSON.stringify({ metaPageHint }) });
    assert.equal(invalid.status, 400);
  }
  const login = async (selectPage: boolean) => {
    const start = await fetch(base + '/integrations/instagram/authorize', { method: 'POST', headers, body: JSON.stringify({ selectPage }) });
    const auth = new URL((await start.json()).authorizationUrl);
    assert.equal(auth.searchParams.get('config_id'), selectPage ? '444' : '555');
    const callback = await fetch(base + '/integrations/oauth/callback?code=test&state=' + auth.searchParams.get('state'),
      { redirect: 'manual', headers: { Cookie: start.headers.get('set-cookie')!.split(';')[0] } });
    return new URL(callback.headers.get('location')!);
  };
  assert.equal((await login(false)).searchParams.get('reason'), 'meta_no_page_target');
  assert.equal((await login(true)).searchParams.get('reason'), 'instagram_page_unavailable');
  authorized = true;
  const result = await login(true);
  assert.equal(result.searchParams.get('status'), 'selection_required');
  const accounts = async () => (await (await fetch(base + '/integrations/connections', { headers })).json()).connections;
  assert.deepEqual(await accounts(), []);
  const selected = await fetch(base + '/integrations/oauth/selections', { method: 'POST',
    headers: { ...headers, 'X-Clicko-Selection': new URLSearchParams(result.hash.slice(1)).get('selection')! },
    body: JSON.stringify({ providerAccountIds: ['99'] }) });
  assert.equal(selected.status, 201);
  assert.doesNotMatch(await selected.text(), /private-page-test/);
  assert.deepEqual((await accounts()).map((a: StoredSocialConnection) => [a.provider, a.username]), [['instagram', 'perfil']]);
});

test('Meta follows only cursors on Graph, deduplicates and limits fallback to granted IDs', async () => {
  const credentials = { clientId: '123', clientSecret: 'fake-test', redirectUri: 'http://localhost' };
  const token = { accessToken: 'example-user', scopes: ['pages_show_list'] };
  const page = { id: '456', name: 'Test', access_token: 'example-page' };
  let empty = false;
  const context = { credentials, signal: AbortSignal.timeout(5000), fetch: (async input => {
    const url = new URL(String(input));
    assert.equal(url.host, 'graph.facebook.com');
    if (url.pathname.endsWith('/me/accounts')) {
      if (empty) return json({ data: [] });
      if (!url.searchParams.has('after')) return json({ data: [page], paging: { next: 'https://example.com/', cursors: { after: 'next' } } });
      assert.equal(url.searchParams.get('after'), 'next');
      return json({ data: [page, { ...page, id: '789' }] });
    }
    if (url.pathname.endsWith('/debug_token')) return json({ data: { is_valid: true, app_id: '123', type: 'USER', granular_scopes: [{ scope: 'pages_show_list', target_ids: ['456', '789'] }] } });
    assert.equal(url.searchParams.get('ids'), '456,789');
    return json({ '456': page, '789': { ...page, id: '789' }, '123': { ...page, id: '123' } });
  }) as typeof fetch };
  const facebook = socialProviderRegistry().get('facebook')!;
  assert.deepEqual((await facebook.accounts(context, token)).map(item => item.id), ['456', '789']);
  empty = true;
  assert.deepEqual((await facebook.accounts(context, token)).map(item => item.id), ['456', '789']);
});

test('OAuth cancellation is explicit and multi-resource selection is one-time and tenant isolated', async t => {
  const keys = ['META_APP_ID', 'META_APP_SECRET', 'META_REDIRECT_URI', 'SOCIAL_TOKEN_ENCRYPTION_KEY'] as const;
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  t.after(() => previous.forEach((value, key) => value === undefined ? delete process.env[key] : process.env[key] = value));
  process.env.META_APP_ID = 'meta-app';
  process.env.META_APP_SECRET = 'meta-secret';
  process.env.META_REDIRECT_URI = 'http://localhost/api/integrations/oauth/callback';
  process.env.SOCIAL_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 12).toString('base64url');
  const fetcher = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/oauth/access_token')) {
      return url.searchParams.get('grant_type') === 'fb_exchange_token'
        ? json({ access_token: 'long-user-token', expires_in: 5_184_000 })
        : json({ access_token: 'short-user-token', expires_in: 3_600 });
    }
    if (url.pathname.endsWith('/me/permissions')) return json({ data: [
      { permission: 'pages_show_list', status: 'granted' },
      { permission: 'pages_read_engagement', status: 'granted' },
      { permission: 'pages_manage_posts', status: 'granted' },
    ] });
    if (url.pathname.endsWith('/me/accounts')) return json({ data: [
      { id: 'page-one', name: 'Página Um', username: 'paginaum', access_token: 'page-token-one', tasks: ['CREATE_CONTENT'] },
      { id: 'page-two', name: 'Página Dois', username: 'paginadois', access_token: 'page-token-two', tasks: ['CREATE_CONTENT'] },
    ] });
    return json({ error: { message: 'unexpected' } }, 400);
  }) as typeof fetch;
  const directory = mkdtempSync(path.join(tmpdir(), 'clicko-social-selection-'));
  const dataFile = path.join(directory, 'social.json');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const app = express();
  app.use(express.json());
  app.use('/api/governance', createGovernanceRouter({ dataFile: null }));
  app.use('/api/integrations', createIntegrationsRouter({ dataFile, fetch: fetcher }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/integrations`;
  const company = { 'x-workspace-id': 'ws-1', 'x-user-id': 'usr-master', 'Content-Type': 'application/json' };
  const personal = { 'x-workspace-id': 'ws-personal', 'x-user-id': 'usr-master-personal', 'Content-Type': 'application/json' };
  const begin = async () => {
    const response = await fetch(`${base}/facebook/authorize`, { method: 'POST', headers: company, body: '{}', redirect: 'manual' });
    const data = await response.json();
    return { state: new URL(data.authorizationUrl).searchParams.get('state')!, cookie: String(response.headers.get('set-cookie') || '').split(';')[0] };
  };

  const cancelled = await begin();
  const cancelResponse = await fetch(`${base}/oauth/callback?state=${encodeURIComponent(cancelled.state)}&error=access_denied`, { redirect: 'manual', headers: { Cookie: cancelled.cookie } });
  assert.equal(cancelResponse.status, 302);
  assert.match(cancelResponse.headers.get('location') || '', /reason=authorization_denied/);
  assert.equal((await (await fetch(`${base}/connections`, { headers: company })).json()).connections.length, 0);

  const authorized = await begin();
  const callback = await fetch(`${base}/oauth/callback?state=${encodeURIComponent(authorized.state)}&code=valid`, { redirect: 'manual', headers: { Cookie: authorized.cookie } });
  assert.equal(callback.status, 302);
  const location = new URL(callback.headers.get('location')!);
  assert.equal(location.searchParams.get('status'), 'selection_required');
  assert.equal(location.searchParams.has('selection'), false);
  const selectionToken = new URLSearchParams(location.hash.slice(1)).get('selection')!;
  assert.match(selectionToken, /^[A-Za-z0-9_-]{43}$/);
  const selectionHeaders = { ...company, 'X-Clicko-Selection': selectionToken };
  assert.equal((await (await fetch(`${base}/connections`, { headers: company })).json()).connections.length, 0);
  assert.equal((await fetch(`${base}/oauth/selections`, { headers: company })).status, 400);
  assert.equal((await fetch(`${base}/oauth/selections`, { headers: { ...personal, 'X-Clicko-Selection': selectionToken } })).status, 404);
  const available = await (await fetch(`${base}/oauth/selections`, { headers: selectionHeaders })).json();
  assert.deepEqual(available.accounts.map((item: { providerAccountId: string }) => item.providerAccountId), ['page-one', 'page-two']);
  assert.equal(JSON.stringify(available).includes('page-token'), false);
  const selected = await fetch(`${base}/oauth/selections`, { method: 'POST', headers: selectionHeaders, body: JSON.stringify({ providerAccountIds: ['page-two'] }) });
  assert.equal(selected.status, 201);
  const connections = await (await fetch(`${base}/connections`, { headers: company })).json();
  assert.deepEqual(connections.connections.map((item: { providerAccountId: string }) => item.providerAccountId), ['page-two']);
  assert.equal((await fetch(`${base}/oauth/selections`, { method: 'POST', headers: selectionHeaders, body: JSON.stringify({ providerAccountIds: ['page-two'] }) })).status, 404);
  const persisted = readFileSync(dataFile, 'utf8');
  for (const secret of ['short-user-token', 'long-user-token', 'page-token-one', 'page-token-two', 'meta-secret']) assert.equal(persisted.includes(secret), false);
});

test('token encryption authenticates ciphertext and provider capabilities follow granted scopes', () => {
  const cipher = createTokenCipher(Buffer.alloc(32, 9).toString('base64url'))!;
  const encrypted = cipher.encrypt('server-only-token');
  assert.equal(encrypted.includes('server-only-token'), false);
  assert.equal(cipher.decrypt(encrypted), 'server-only-token');
  const parts = encrypted.split(':');
  const ciphertext = Buffer.from(parts.at(-1)!, 'base64url');
  ciphertext[0] ^= 1;
  parts[parts.length - 1] = ciphertext.toString('base64url');
  assert.throws(() => cipher.decrypt(parts.join(':')));
  const oldKey = Buffer.alloc(32, 3).toString('base64url');
  const newKey = Buffer.alloc(32, 4).toString('base64url');
  const oldCipher = createTokenCipher(oldKey)!;
  const oldPayload = oldCipher.encrypt('rotatable-token');
  const rotatedCipher = createTokenCipher(newKey, [oldKey])!;
  assert.equal(rotatedCipher.decrypt(oldPayload), 'rotatable-token');
  assert.throws(() => oldCipher.decrypt(rotatedCipher.encrypt('new-token')));

  const providers = socialProviderRegistry();
  assert.deepEqual([...providers.keys()], ['instagram', 'facebook', 'tiktok', 'youtube', 'threads', 'x']);
  for(const [name,provider] of providers){
    const redirectUri='https://app.example.test/api/integrations/oauth/callback';
    const url=new URL(provider.authorizationUrl({credentials:{clientId:'fixture',clientSecret:'fixture-private',redirectUri},
      state:'one-time-test',redirectUri,codeChallenge:'test-challenge'}));
    assert.equal(url.protocol,'https:',name);
    assert.equal(url.searchParams.get('state'),'one-time-test',name);
    assert.equal(url.searchParams.get('redirect_uri'),redirectUri,name);
    assert.ok(!url.href.includes('fixture-private'),name);
    const caps=provider.capabilities([]);
    assert.ok(!caps.canPublishImage && !caps.canPublishVideo && !caps.canPublishText,name);
  }
  assert.equal(providers.get('youtube')!.capabilities(['https://www.googleapis.com/auth/youtube.upload']).canPublishVideo, false);
  assert.equal(providers.get('youtube')!.capabilities(['https://www.googleapis.com/auth/youtube.readonly']).canPublishVideo, false);
  assert.equal(providers.get('youtube')!.capabilities(['https://www.googleapis.com/auth/youtube.readonly']).canReadAnalytics, true);
  const youtubeAuthorization = new URL(providers.get('youtube')!.authorizationUrl({
    credentials: { clientId: 'youtube-test', clientSecret: 'server-secret', redirectUri: 'http://localhost/callback' },
    redirectUri: 'http://localhost/callback', state: 'test-state', codeChallenge: 'test-challenge',
  }));
  assert.equal(youtubeAuthorization.searchParams.get('scope'), 'https://www.googleapis.com/auth/youtube.readonly');
  assert.equal(providers.get('instagram')!.capabilities(['instagram_manage_insights']).canReadAnalytics, true);
  assert.equal(providers.get('tiktok')!.capabilities(['user.info.basic']).canReadProfile, true);
  assert.equal(linkedinProvider.capabilities(['w_member_social']).canPublishText, true);
  assert.equal(providers.get('threads')!.capabilities(['threads_content_publish']).canPublishImage, true);
  assert.equal(pinterestProvider.capabilities(['pins:write']).canPublishImage, true);
  assert.equal(providers.get('x')!.capabilities(['tweet.write', 'media.write']).canPublishVideo, true);

  assert.throws(() => validatePublishRequest({ kind: 'image', mediaUrls: ['http://unsafe.example/image.png'] }, { ...emptyCapabilities(), canPublishImage: true }), /SOCIAL_MEDIA_URL_INVALID/);
  assert.throws(() => validatePublishRequest({ kind: 'story' }, emptyCapabilities()), /SOCIAL_CAPABILITY_UNAVAILABLE/);
});

test('only TikTok v2 accepts the ok envelope, and only on HTTP success', async () => {
  const url = 'https://open.tiktokapis.com/v2/user/info/';
  const success = {error:{code:'ok',message:''},data:{user:{open_id:'test'}}};
  assert.deepEqual(await providerJson(async () => json(success),url),success);
  await assert.rejects(providerJson(async () => json(success,400),url));
  await assert.rejects(providerJson(async () => json({error:{code:'invalid_token'}}),url));
  await assert.rejects(providerJson(async () => json(success),'https://provider.example/v2/user/info/'));
});

test('Threads preview requires a verified profile and never imports write access', async t => {
  const env = {
    THREADS_APP_ID: 'fixture', THREADS_APP_SECRET: 'fixture-secret',
    THREADS_REDIRECT_URI: 'http://localhost/api/integrations/oauth/callback',
    SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64url'),
    CLICKO_YOUTUBE_TRIAL: 'true', PUBLIC_APP_URL: '', APP_URL: '',
  };
  const previous = new Map(Object.keys(env).map(key => [key, process.env[key]]));
  t.after(() => previous.forEach((value, key) => value === undefined ? delete process.env[key] : process.env[key] = value));
  Object.assign(process.env, env);
  let verified = false;
  const app = express();
  app.use(express.json());
  app.use('/api/governance', createGovernanceRouter({ dataFile: null }));
  app.use(createIntegrationsRouter({ dataFile: null, schedulerIntervalMs: 0, fetch: async input => {
    switch (new URL(String(input)).pathname) {
      case '/oauth/access_token': return json({ access_token: 'short', scope: 'threads_content_publish' });
      case '/access_token': return json({ access_token: 'long', expires_in: 5184000 });
      case '/v1.0/me': return json(verified ? { id: '123', username: 'sample' } : {});
      default: throw new Error('Unexpected provider request');
    }
  }}));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => { server.close(); });
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const headers = { 'x-workspace-id': 'ws-1', 'x-user-id': 'usr-master', 'Content-Type': 'application/json' };
  for (verified of [false, true]) {
    const start = await fetch(base + '/threads/authorize', { method: 'POST', headers, body: '{}' });
    assert.equal(start.status, 200);
    const state = new URL((await start.json()).authorizationUrl).searchParams.get('state');
    const result = await fetch(base + '/oauth/callback?code=test&state=' + state, {
      redirect: 'manual', headers: { Cookie: start.headers.get('set-cookie')!.split(';')[0] },
    });
    assert.equal(new URL(result.headers.get('location')!, base).searchParams.get('status'), verified ? 'connected' : 'error');
    const { connections } = await (await fetch(base + '/connections', { headers })).json();
    assert.equal(connections.length, verified ? 1 : 0);
    if (verified) assert.equal(connections[0].capabilities.canPublishText, false);
  }
});

test('Threads preview requests basic access only and preserves the redirect and state', () => {
  const adapter = socialProviderRegistry().get('threads')!;
  const redirectUri = 'https://clicko-studios-previa.vercel.app/api/integrations/oauth/callback';
  const credentials = { clientId:'fixture', clientSecret:'fixture-secret', redirectUri };
  const url = new URL(adapter.authorizationUrl({ credentials, redirectUri, state:'fixture', connectionOnly:true }));
  assert.equal(url.searchParams.get('scope'), 'threads_basic');
  assert.equal(url.searchParams.get('redirect_uri'), redirectUri);
  assert.equal(url.searchParams.get('state'), 'fixture');
  assert.equal(adapter.capabilities(['threads_basic']).canPublishText, false);
  assert.equal(adapter.capabilities(['threads_basic']).canReplyComments, false);
});

test('LinkedIn connection-only requests profile without email or publication', () => {
  const adapter = linkedinProvider;
  const redirectUri = 'https://clicko-studios-previa.vercel.app/api/integrations/oauth/callback';
  const credentials = { clientId:'fixture', clientSecret:'fixture-secret', redirectUri };
  const url = new URL(adapter.authorizationUrl({ credentials, redirectUri, state:'fixture', connectionOnly:true }));
  assert.equal(url.searchParams.get('scope'), 'openid profile');
  assert.equal(url.searchParams.get('redirect_uri'), redirectUri);
  assert.equal(adapter.capabilities(['openid','profile']).canPublishText, false);
});

test('X connection-only uses PKCE without publishing permissions', () => {
  const adapter = socialProviderRegistry().get('x')!;
  const redirectUri = 'https://clicko-studios-previa.vercel.app/api/integrations/oauth/callback';
  const credentials = { clientId:'fixture', clientSecret:'fixture-secret', redirectUri };
  const input = { credentials, redirectUri, state:'fixture', connectionOnly:true };
  assert.throws(() => adapter.authorizationUrl(input));
  const params = new URL(adapter.authorizationUrl({...input, codeChallenge:'challenge'})).searchParams;
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.equal(params.get('scope'), 'tweet.read users.read offline.access');
  assert.equal(adapter.capabilities(params.get('scope')!.split(' ')).canPublishText, false);
});

test('TikTok Login Kit requests only profile information for connection-only accounts', () => {
  const adapter = socialProviderRegistry().get('tiktok')!;
  const redirectUri = 'https://clicko-studios-previa.vercel.app/api/integrations/oauth/callback';
  const credentials = { clientId:'fixture', clientSecret:'fixture-secret', redirectUri };
  const scopes = (connectionOnly: boolean) => new URL(adapter.authorizationUrl({ credentials, redirectUri, state:'fixture', connectionOnly })).searchParams.get('scope');
  assert.equal(scopes(true), 'user.info.basic');
  assert.equal(scopes(false), 'user.info.basic,video.list,video.publish');
  assert.equal(adapter.capabilities(['user.info.basic']).canPublishVideo, false);
});

test('providers remain unavailable until client id, secret and exact redirect URI are all configured', t => {
  const keys = ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REDIRECT_URI'] as const;
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  t.after(() => previous.forEach((value, key) => value === undefined ? delete process.env[key] : process.env[key] = value));
  process.env.TIKTOK_CLIENT_KEY = 'configured-client';
  process.env.TIKTOK_CLIENT_SECRET = 'configured-secret';
  delete process.env.TIKTOK_REDIRECT_URI;
  assert.equal(socialProviderRegistry().get('tiktok')!.credentials(), null);
  process.env.TIKTOK_REDIRECT_URI = 'http://localhost:3000/api/integrations/oauth/callback';
  assert.equal(socialProviderRegistry().get('tiktok')!.credentials()?.redirectUri, process.env.TIKTOK_REDIRECT_URI);
});

test('Meta exchanges the authorization code for a long-lived server-side token', async t => {
  const keys = ['META_APP_ID', 'META_APP_SECRET', 'META_REDIRECT_URI'] as const;
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  t.after(() => previous.forEach((value, key) => value === undefined ? delete process.env[key] : process.env[key] = value));
  process.env.META_APP_ID = 'meta-test-app';
  process.env.META_APP_SECRET = 'meta-test-secret';
  process.env.META_REDIRECT_URI = 'http://localhost:3000/api/integrations/oauth/callback';
  const requests: URL[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    requests.push(url);
    return url.searchParams.get('grant_type') === 'fb_exchange_token'
      ? json({ access_token: 'long-lived-token', expires_in: 5_184_000 })
      : json({ access_token: 'short-lived-token', expires_in: 3_600 });
  }) as typeof fetch;
  const provider = socialProviderRegistry().get('facebook')!;
  const token = await provider.exchangeCode({ credentials: provider.credentials()!, fetch: fetcher, signal: AbortSignal.timeout(1_000) }, {
    code: 'authorization-code', redirectUri: process.env.META_REDIRECT_URI,
  });
  assert.equal(token.accessToken, 'long-lived-token');
  assert.equal(requests.length, 2);
  assert.equal(requests[1].searchParams.get('grant_type'), 'fb_exchange_token');
  assert.equal(requests[1].searchParams.get('fb_exchange_token'), 'short-lived-token');
});

test('provider HTTP retries safe transient reads at most three times and never retries writes implicitly', async () => {
  let reads = 0;
  const readFetcher = (async () => {
    reads += 1;
    return reads < 3 ? json({ error: { code: 'rate_limit' } }, 429) : json({ ok: true });
  }) as typeof fetch;
  assert.deepEqual(await providerJson(readFetcher, 'https://provider.example/resource'), { ok: true });
  assert.equal(reads, 3);

  let writes = 0;
  const writeFetcher = (async () => { writes += 1; return json({ error: { code: 'unavailable' } }, 503); }) as typeof fetch;
  await assert.rejects(() => providerJson(writeFetcher, 'https://provider.example/publish', { method: 'POST' }), /SOCIAL_PROVIDER_UNAVAILABLE/);
  assert.equal(writes, 1);
});

test('social webhook verification requires the exact raw body and constant-time challenge match', () => {
  const secret = 'webhook-test-secret';
  const rawBody = Buffer.from('{"event":"updated","id":"social-1"}');
  const signature = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  assert.equal(verifySocialWebhookSignature({ rawBody, secret, signature }), true);
  assert.equal(verifySocialWebhookSignature({ rawBody: Buffer.from('{"id":"social-1","event":"updated"}'), secret, signature }), false);
  assert.equal(verifySocialWebhookSignature({ rawBody, secret, signature: 'sha256=invalid' }), false);
  assert.equal(verifySocialWebhookChallenge('challenge-token', 'challenge-token'), true);
  assert.equal(verifySocialWebhookChallenge('challenge-token', 'other-token'), false);
});

test('YouTube OAuth checks the channel, refreshes a read-only connection and disconnects it', async t => {
  const env = { GOOGLE_CLIENT_ID: 'local-test', GOOGLE_CLIENT_SECRET: 'secret-test',
    GOOGLE_REDIRECT_URI: 'http://localhost/api/integrations/oauth/callback', PUBLIC_APP_URL: 'http://localhost',
    AUTH_EMAIL_VERIFICATION_REQUIRED: 'false', SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 6).toString('base64url') };
  const previous = Object.keys(env).map(key => [key, process.env[key]] as const);
  t.after(() => { for (const [k, v] of previous) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  Object.assign(process.env, env);
  const app = express();
  app.use(express.json());
  app.use('/api/governance', createGovernanceRouter({ dataFile: null }));
  let channel = '';
  let refreshed = false;
  let revoked = false;
  const scope = 'https://www.googleapis.com/auth/youtube.readonly';
  app.use('/api/integrations', createIntegrationsRouter({ dataFile: null, fetch: async (input, init) => {
    const url = new URL(String(input));
    const form = new URLSearchParams(String(init?.body));
    if (url.href === 'https://oauth2.googleapis.com/token') {
      assert.equal(form.get('client_secret'), env.GOOGLE_CLIENT_SECRET);
      if (form.get('grant_type') === 'refresh_token') {
        assert.equal(form.get('refresh_token'), 'refresh-test');
        refreshed = true;
        return json({ access_token: 'renewed-test', expires_in: 3600 });
      }
      assert.ok(form.get('code_verifier'));
      assert.equal(form.get('redirect_uri'), env.GOOGLE_REDIRECT_URI);
      return json({ access_token: 'oauth-test', refresh_token: 'refresh-test', expires_in: 30, scope });
    }
    if (url.href === 'https://oauth2.googleapis.com/revoke') {
      revoked = form.get('token') === 'renewed-test';
      return json({});
    }
    assert.equal(url.origin + url.pathname, 'https://www.googleapis.com/youtube/v3/channels');
    assert.equal(url.searchParams.get('mine'), 'true');
    assert.equal(new Headers(init?.headers).get('Authorization'), refreshed ? 'Bearer renewed-test' : 'Bearer oauth-test');
    return json({ items: channel ? [{ id: 'channel-test', snippet: { title: channel, customUrl: '@test' } }] : [] });
  } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  const signup = await fetch(base + '/governance/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'YouTube Test', email: 'youtube@example.test', password: 'SenhaForte9', confirmation: 'SenhaForte9', termsAccepted: true, privacyAccepted: true }) });
  const headers = { 'Content-Type': 'application/json', Cookie: signup.headers.get('set-cookie')!.split(';')[0] };
  const post = (route: string, body = {}) => fetch(base + route, { method: 'POST', headers, body: JSON.stringify(body) });
  assert.equal((await post('/governance/billing/free')).status, 200);
  const login = async () => {
    const start = await post('/integrations/youtube/authorize');
    const auth = new URL((await start.json()).authorizationUrl);
    assert.equal(auth.origin, 'https://accounts.google.com');
    assert.equal(auth.searchParams.get('scope'), scope);
    assert.equal(auth.searchParams.get('access_type'), 'offline');
    assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
    assert.match(auth.searchParams.get('prompt')!, /select_account/);
    assert.ok(!auth.href.includes(env.GOOGLE_CLIENT_SECRET));
    const callback = await fetch(base + '/integrations/oauth/callback?code=test&state=' + auth.searchParams.get('state'),
      { redirect: 'manual', headers: { Cookie: start.headers.get('set-cookie')!.split(';')[0] } });
    return new URL(callback.headers.get('location')!).searchParams;
  };
  const list = async () => {
    const data = await (await fetch(base + '/integrations/connections', { headers })).text();
    assert.doesNotMatch(data, /secret-test|refresh-test|oauth-test|renewed-test/);
    return JSON.parse(data).connections;
  };
  assert.equal((await login()).get('reason'), 'youtube_channel_missing');
  assert.deepEqual(await list(), []);
  channel = 'Canal';
  assert.equal((await login()).get('status'), 'connected');
  const [stored] = await list();
  assert.equal(stored.providerAccountId, 'channel-test');
  assert.equal(stored.capabilities.canPublishVideo, false);
  channel = 'Atualizado';
  assert.equal((await post('/integrations/youtube/sync', { connectionId: stored.id })).status, 200);
  assert.ok(refreshed);
  assert.equal((await list())[0].displayName, channel);
  assert.equal((await post('/integrations/youtube/disconnect', { connectionId: stored.id })).status, 200);
  assert.ok(revoked);
  assert.deepEqual(await list(), []);
});

test('Instagram and Threads wait for their media container before sending the final publish command', async () => {
  for (const provider of ['instagram', 'threads'] as const) {
    const adapter = socialProviderRegistry().get(provider)!;
    for (const ready of [false, true]) {
      const actions: string[] = [];
      const run = () => adapter.publish!({
        credentials: { clientId: 'test', clientSecret: 'test', redirectUri: 'http://localhost/callback' },
        signal: AbortSignal.timeout(1000), fetch: async input => {
          const path = new URL(String(input)).pathname.split('/').at(-1)!;
          actions.push(path);
          if (path === 'container') return json({ [provider === 'instagram' ? 'status_code' : 'status']: ready ? 'FINISHED' : 'ERROR' });
          return json({ id: path.endsWith('_publish') ? 'post' : 'container' });
        },
      }, { accessToken: 'test', scopes: [] }, { provider, providerMetadata: {}, providerAccountId: '12' } as StoredSocialConnection,
      { kind: 'short_video', mediaUrls: ['https://cdn.example.test/video.mp4'] });
      if (ready) assert.equal((await run()).providerPostId, 'post');
      else await assert.rejects(run());
      assert.equal(actions[1], 'container');
      assert.equal(actions.filter(action => action.endsWith('_publish')).length, ready ? 1 : 0);
    }
  }
});

test('social profile collectors preserve zero and reject foreign or absent counters', async () => {
  const registry = socialProviderRegistry();
  for (const [provider, body] of [
    ['facebook', { id: '12', followers_count: 0 }],
    ['instagram', { id: '12', followers_count: 0 }],
    ['tiktok', { data: { user: { open_id: '12', follower_count: 0 } } }],
    ['threads', { data: [{ name: 'followers_count', id: '12/insights/followers_count/day', total_value: { value: 0 } }] }],
  ] as const) {
    const read = (id: string, payload: unknown) => registry.get(provider)!.analytics!({
      credentials: { clientId: 'test', clientSecret: 'test', redirectUri: 'http://localhost/callback' },
      fetch: async () => json(payload), signal: AbortSignal.timeout(1000),
    }, { accessToken: 'test', scopes: [] }, { provider, providerMetadata: {}, providerAccountId: id } as StoredSocialConnection,
    { from: '2026-12-01', to: '2026-12-01' });
    assert.deepEqual((await read('12', body)).metrics, { followers: 0 });
    await assert.rejects(read('99', body));
    await assert.rejects(read('12', {}));
  }
});

test('TikTok status checks never POST another video and only explicit completion confirms delivery', async () => {
  const adapter = socialProviderRegistry().get('tiktok')!;
  for (const [state, expected] of [['PROCESSING_DOWNLOAD', 'processing'], ['FAILED', 'failed'], ['PUBLISH_COMPLETE', 'published']]) {
    assert.equal(await adapter.publicationStatus!({
      credentials: { clientId: 'test', clientSecret: 'test', redirectUri: 'http://localhost/callback' },
      signal: AbortSignal.timeout(1000), fetch: async (input, init) => {
        assert.equal(String(input), 'https://open.tiktokapis.com/v2/post/publish/status/fetch/');
        assert.deepEqual(JSON.parse(String(init?.body)), { publish_id: 'job-one' });
        return json({ data: { status: state } });
      },
    }, { accessToken: 'test', scopes: [] }, 'job-one'), expected);
  }
});

test('official YouTube and X profile snapshots preserve provider metrics and only map equivalent totals', async () => {
  const connection = (provider: 'youtube' | 'x', providerAccountId: string): StoredSocialConnection => ({
    id: `social-${provider}`, ownerType: 'workspace', ownerId: 'ws-analytics', provider, providerAccountId,
    displayName: provider, accessTokenEncrypted: 'encrypted', scopes: [], status: 'connected', capabilities: emptyCapabilities(),
    providerMetadata: {}, createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z',
  });
  const registry = socialProviderRegistry();
  const youtube = registry.get('youtube')!;
  const youtubeAnalytics = await youtube.analytics!({
    credentials: { clientId: 'test', clientSecret: 'test', redirectUri: 'http://localhost/callback' }, signal: AbortSignal.timeout(1_000),
    fetch: (async () => json({ items: [{ statistics: { subscriberCount: '1250', viewCount: '8400', videoCount: '19' } }] })) as typeof fetch,
  }, { accessToken: 'token', scopes: [] }, connection('youtube', 'channel-1'), { from: '2026-09-01', to: '2026-09-13' });
  assert.deepEqual(youtubeAnalytics.metrics, { followers: 1250, views: 8400 });
  assert.deepEqual(youtubeAnalytics.providerMetrics, { subscriberCount: 1250, viewCount: 8400, videoCount: 19 });
  const hidden = await youtube.analytics!({
    credentials: { clientId: 'test', clientSecret: 'test', redirectUri: 'http://localhost/callback' }, signal: AbortSignal.timeout(1_000),
    fetch: async () => json({ items: [{ statistics: { hiddenSubscriberCount: true, subscriberCount: null, viewCount: '0' } }] }),
  }, { accessToken: 'token', scopes: [] }, connection('youtube', 'channel-1'), { from: '2026-09-01', to: '2026-09-13' });
  assert.deepEqual(hidden.providerMetrics, { viewCount: 0 });
  assert.deepEqual(hidden.metrics, { views: 0 });
  assert.equal(hidden.rawMetadata?.hiddenSubscriberCount, true);

  const x = registry.get('x')!;
  const xAnalytics = await x.analytics!({
    credentials: { clientId: 'test', clientSecret: 'test', redirectUri: 'http://localhost/callback' }, signal: AbortSignal.timeout(1_000),
    fetch: (async () => json({ data: { public_metrics: { followers_count: 240, following_count: 31, tweet_count: 82 } } })) as typeof fetch,
  }, { accessToken: 'token', scopes: [] }, connection('x', 'x-user-1'), { from: '2026-09-01', to: '2026-09-13' });
  assert.deepEqual(xAnalytics.metrics, { followers: 240 });
  assert.deepEqual(xAnalytics.providerMetrics, { followers_count: 240, following_count: 31, tweet_count: 82 });
});

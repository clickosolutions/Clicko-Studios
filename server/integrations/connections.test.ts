import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createGovernanceRouter } from '../governance';
import { createIntegrationsRouter } from '../integrations';
import { createTokenCipher } from './crypto';
import { SocialIntegrationRepository } from './repository';
import { socialProviderRegistry } from './providers/registry';
import { providerJson, socialExternalIntegrationsEnabled } from './http';
import { emptyCapabilities, socialProviderIds, type SocialProviderId } from './types';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const headers = { 'Content-Type': 'application/json', 'x-workspace-id': 'ws-1', 'x-user-id': 'usr-master' };

async function fixture(t: TestContext, fetcher: typeof fetch) {
  const values: Record<string, string | undefined> = {
    META_APP_ID: 'fixture-app', META_APP_SECRET: 'fixture-secret',
    GOOGLE_CLIENT_ID: 'fixture-app', GOOGLE_CLIENT_SECRET: 'fixture-secret',
    TIKTOK_CLIENT_KEY: 'fixture-app', TIKTOK_CLIENT_SECRET: 'fixture-secret',
    LINKEDIN_CLIENT_ID: 'fixture-app', LINKEDIN_CLIENT_SECRET: 'fixture-secret',
    THREADS_APP_ID: 'fixture-app', THREADS_APP_SECRET: 'fixture-secret',
    PINTEREST_APP_ID: 'fixture-app', PINTEREST_APP_SECRET: 'fixture-secret',
    X_CLIENT_ID: 'fixture-app', X_CLIENT_SECRET: 'fixture-secret',
    SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 21).toString('base64url'),
    PUBLIC_APP_URL: undefined, APP_URL: undefined, CLICKO_DEV_MODE: undefined, CLICKO_LOCAL_OWNER_MODE: undefined,
    SOCIAL_STORAGE_DRIVER: 'json', LINKEDIN_SCOPES: undefined, THREADS_SCOPES: undefined, PINTEREST_SCOPES: undefined,
  };
  for (const prefix of ['META', 'GOOGLE', 'TIKTOK', 'LINKEDIN', 'THREADS', 'PINTEREST', 'X']) {
    values[`${prefix}_REDIRECT_URI`] = 'http://localhost/api/integrations/oauth/callback';
  }
  const previous = new Map(Object.keys(values).map(key => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) value === undefined ? delete process.env[key] : process.env[key] = value;
  t.after(() => previous.forEach((value, key) => value === undefined ? delete process.env[key] : process.env[key] = value));
  const repository = new SocialIntegrationRepository(null);
  const cipher = createTokenCipher(process.env.SOCIAL_TOKEN_ENCRYPTION_KEY)!;
  const app = express();
  app.use(express.json());
  app.use('/api/governance', createGovernanceRouter({ dataFile: null }));
  app.use('/api/integrations', createIntegrationsRouter({ repository, fetch: fetcher }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/integrations`;
  for (const prefix of ['META', 'GOOGLE', 'TIKTOK', 'LINKEDIN', 'THREADS', 'PINTEREST', 'X']) process.env[`${prefix}_REDIRECT_URI`] = `${base}/oauth/callback`;
  const request = (route: string, init: RequestInit = {}) => fetch(base + route, { ...init, headers: { ...headers, ...init.headers }, redirect: 'manual' });
  const add = (provider: SocialProviderId, id: string, extras = {}) => repository.upsert({
    ownerType: 'workspace', ownerId: 'ws-1', provider, providerAccountId: id, displayName: id,
    accessTokenEncrypted: cipher.encrypt(id), refreshTokenEncrypted: cipher.encrypt(`refresh-${id}`),
    scopes: ['user.info.basic'], status: 'connected', capabilities: emptyCapabilities(), providerMetadata: {}, ...extras,
  }, new Date().toISOString());
  return { base, request, repository, add };
}

test('all eight OAuth adapters complete an offline authorization, profile test, sync and disconnect without exposing tokens', async t => {
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const host = url.hostname;
    const token = { access_token: 'fixture-private-token', refresh_token: 'fixture-private-refresh', expires_in: 86400,
      scope: 'user.info.basic openid profile email w_member_social https://www.googleapis.com/auth/youtube.readonly user_accounts:read boards:read pins:read pins:write tweet.read users.read offline.access' };
    if (host === 'graph.facebook.com') {
      if (url.pathname.endsWith('/oauth/access_token')) return json(token);
      if (url.pathname.endsWith('/permissions')) return json({ data: [{ permission: 'pages_show_list', status: 'granted' }, { permission: 'instagram_basic', status: 'granted' }] });
      if (url.pathname.endsWith('/me/accounts')) return json({ data: [{ id: 'fb-1', name: 'Fixture Page', access_token: 'fixture-page-token', instagram_business_account: { id: 'ig-1', username: 'fixture' } }] });
      if (url.pathname.endsWith('/fb-1')) return json({ id: 'fb-1', name: 'Fixture Page' });
      if (url.pathname.endsWith('/ig-1')) return json({ id: 'ig-1', username: 'fixture' });
    }
    if (host === 'open.tiktokapis.com') {
      if (url.pathname.includes('/oauth/')) return json(token);
      if (url.pathname.includes('/user/info/')) return json({ data: { user: { open_id: 'tt-1', display_name: 'Fixture' } }, error: { code: 'ok', message: '', log_id: 'fixture-log' } });
    }
    if (host === 'oauth2.googleapis.com') return json(url.pathname === '/revoke' ? {} : token);
    if (host === 'www.googleapis.com' && url.pathname.endsWith('/channels')) return json({ items: [{ id: 'yt-1', snippet: { title: 'Fixture Channel' } }] });
    if (host === 'www.linkedin.com') return json(token);
    if (host === 'api.linkedin.com' && url.pathname.endsWith('/userinfo')) return json({ sub: 'li-1', name: 'Fixture Member' });
    if (host === 'graph.threads.net') {
      if (url.pathname.endsWith('/access_token') || url.pathname.endsWith('/refresh_access_token')) return json(token);
      if (url.pathname.endsWith('/permissions')) return json({ data: [{ permission: 'threads_basic', status: 'granted' }] });
      if (url.pathname.endsWith('/me')) return json({ id: 'th-1', username: 'fixture' });
    }
    if (host === 'api.pinterest.com') {
      if (url.pathname.endsWith('/oauth/token')) return json(token);
      if (url.pathname.endsWith('/user_account')) return json({ id: 'pin-1', username: 'fixture' });
      if (url.pathname.endsWith('/boards')) return json({ items: [{ id: 'board-1', name: 'Fixture Board' }] });
    }
    if (host === 'api.x.com' || host === 'api.twitter.com') {
      if (url.pathname.endsWith('/oauth2/token') || url.pathname.endsWith('/oauth2/revoke')) return json(token);
      if (url.pathname.endsWith('/users/me')) return json({ data: { id: 'x-1', name: 'Fixture', username: 'fixture' } });
    }
    assert.fail(`Unexpected fixture request: ${host}${url.pathname} ${init?.method || 'GET'}`);
  }) as typeof fetch;
  const { base, request, repository } = await fixture(t, fetcher);
  for (const provider of socialProviderIds) await t.test(provider, async () => {
    const begin = await request(`/${provider}/authorize`, { method: 'POST', body: JSON.stringify({ returnTo: '/connected-accounts' }) });
    assert.equal(begin.status, 200);
    const authorization = new URL((await begin.json()).authorizationUrl);
    assert.equal(authorization.protocol, 'https:');
    assert.equal(authorization.searchParams.has('client_secret'), false);
    if (socialProviderRegistry().get(provider)!.usesPkce) assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
    const callback = await fetch(`${base}/oauth/callback?state=${authorization.searchParams.get('state')}&code=fixture-code`, {
      redirect: 'manual', headers: { Cookie: String(begin.headers.get('set-cookie')).split(';')[0] },
    });
    assert.equal(new URL(callback.headers.get('location')!).searchParams.get('status'), 'connected');
    const list = await (await request('/connections')).json();
    assert.doesNotMatch(JSON.stringify(list), /fixture-private|fixture-page-token|accessTokenEncrypted|refreshTokenEncrypted/);
    const connection = list.connections.find((item: { provider: string }) => item.provider === provider);
    assert.ok(connection);
    assert.equal((await (await request(`/${provider}/test`, { method: 'POST', body: JSON.stringify({ connectionId: connection.id }) })).json()).healthy, true);
    const resources = await request(`/${provider}/resources?connectionId=${connection.id}`);
    assert.equal(resources.status, 200);
    assert.equal((await resources.json()).resources.length, 1);
    assert.equal((await request(`/${provider}/sync`, { method: 'POST', body: JSON.stringify({ connectionId: connection.id }) })).status, 200);
    if (socialProviderRegistry().get(provider)!.refresh) assert.equal((await request(`/${provider}/refresh`, { method: 'POST', body: JSON.stringify({ connectionId: connection.id }) })).status, 200);
    assert.equal((await request(`/${provider}/disconnect`, { method: 'POST', body: JSON.stringify({ connectionId: connection.id }) })).status, 200);
    assert.equal(repository.list({ ownerType: 'workspace', ownerId: 'ws-1' }, provider).length, 0);
  });
});

test('account actions isolate same-provider profiles, reject unknown IDs, and never report a revoked sync as successful', async t => {
  let revoked = false;
  const calls: string[] = [];
  const fetcher = (async (_input: string | URL | Request, init?: RequestInit) => {
    const token = new Headers(init?.headers).get('Authorization')!.replace('Bearer ', '');
    calls.push(token);
    return revoked ? json({ error: { code: 'invalid_token' } }, 401) : json({ data: { user: { open_id: token, display_name: `Validated ${token}` } }, error: { code: 'ok' } });
  }) as typeof fetch;
  const { request, repository, add } = await fixture(t, fetcher);
  const first = add('tiktok', 'first');
  const second = add('tiktok', 'second');
  const body = JSON.stringify({ connectionId: first.id });
  assert.equal((await (await request('/tiktok/test', { method: 'POST', body })).json()).healthy, true);
  assert.deepEqual(calls, ['first']);
  const resources = await (await request(`/tiktok/resources?connectionId=${first.id}`)).json();
  assert.deepEqual(resources.resources.map((item: { id: string }) => item.id), ['first']);
  for (const route of ['test', 'refresh', 'sync', 'disconnect']) {
    assert.equal((await request(`/tiktok/${route}`, { method: 'POST', body: '{"connectionId":"unknown"}' })).status, 404);
    assert.equal((await request(`/tiktok/${route}`, { method: 'POST', body: '{"connectionId":123}' })).status, 400);
  }
  revoked = true;
  assert.equal((await request('/tiktok/sync', { method: 'POST', body })).status, 401);
  const stored = repository.list({ ownerType: 'workspace', ownerId: 'ws-1' });
  assert.equal(stored.find(item => item.id === first.id)?.status, 'authorization_revoked');
  assert.equal(stored.find(item => item.id === first.id)?.lastSyncedAt, undefined);
  assert.equal(stored.find(item => item.id === second.id)?.status, 'connected');
  assert.equal(calls.includes('second'), false);
});

test('expired authorization remains expired and an expired refresh token is never sent to the provider', async t => {
  let calls = 0;
  const { request, add, repository } = await fixture(t, (async () => { calls++; assert.fail('expired credential must not be sent'); }) as typeof fetch);
  const connection = add('tiktok', 'expired', { tokenExpiresAt: '2020-01-01T00:00:00.000Z', refreshTokenExpiresAt: '2020-01-01T00:00:00.000Z' });
  const result = await (await request('/tiktok/test', { method: 'POST', body: JSON.stringify({ connectionId: connection.id }) })).json();
  assert.equal(result.healthy, false);
  assert.equal(result.results[0].status, 'expired');
  assert.equal(repository.list({ ownerType: 'workspace', ownerId: 'ws-1' })[0].status, 'expired');
  assert.equal(calls, 0);
});

test('renewable short-lived access tokens do not falsely ask for reconnection', async t => {
  const { request, add } = await fixture(t, (async () => assert.fail('listing must not call a provider')) as typeof fetch);
  const expiresSoon = new Date(Date.now() + 60 * 60_000).toISOString();
  const renewable = add('youtube', 'renewable', { tokenExpiresAt: expiresSoon });
  const nonRenewable = add('facebook', 'non-renewable', { tokenExpiresAt: expiresSoon, refreshTokenEncrypted: undefined });
  const connections = (await (await request('/connections')).json()).connections;
  assert.equal(connections.find((item: { id: string }) => item.id === renewable.id).tokenExpiring, false);
  assert.equal(connections.find((item: { id: string }) => item.id === nonRenewable.id).tokenExpiring, true);
});

test('resource selection and sync preferences persist on the server and reject another account', async t => {
  const { request, add, repository } = await fixture(t, (async () => assert.fail('channel preferences must not call a provider')) as typeof fetch);
  const scopes = ['https://www.googleapis.com/auth/youtube.readonly'];
  const account = add('youtube', 'channel-one', { scopes, capabilities: { ...emptyCapabilities(), canReadProfile: true, canReadAnalytics: true } });
  const route = `/connections/${account.id}/preferences`;
  const body = JSON.stringify({ selectedResourceIds: ['channel-one'], syncPreferences: ['profile', 'analytics'] });
  assert.equal((await request(route, { method: 'PATCH', body })).status, 200);
  const stored = repository.list({ ownerType: 'workspace', ownerId: 'ws-1' }, 'youtube')[0];
  assert.deepEqual(stored.selectedResourceIds, ['channel-one']);
  assert.deepEqual(stored.syncPreferences, ['profile', 'analytics']);
  const listed = (await (await request('/connections')).json()).connections[0];
  assert.deepEqual(listed.selectedResourceIds, ['channel-one']);
  assert.deepEqual(listed.syncPreferences, ['profile', 'analytics']);
  assert.equal((await request(route, { method: 'PATCH', body: JSON.stringify({ selectedResourceIds: ['other-channel'], syncPreferences: ['profile'] }) })).status, 400);
  assert.equal((await request(route, { method: 'PATCH', body: JSON.stringify({ selectedResourceIds: ['channel-one'], syncPreferences: ['publishing'] }) })).status, 403);
  assert.deepEqual(repository.list({ ownerType: 'workspace', ownerId: 'ws-1' }, 'youtube')[0].selectedResourceIds, ['channel-one']);
});

test('unsafe return paths stay local and malformed callbacks cannot start OAuth', async t => {
  let calls = 0;
  const { base, request } = await fixture(t, (async () => { calls++; return json({}); }) as typeof fetch);
  for (const returnTo of ['//evil.test', '/\\evil.test', '/\n/evil.test', 'https://evil.test']) {
    const begin = await request('/tiktok/authorize', { method: 'POST', body: JSON.stringify({ returnTo }) });
    const authorization = new URL((await begin.json()).authorizationUrl);
    const callback = await fetch(`${base}/oauth/callback?state=${authorization.searchParams.get('state')}&error=access_denied`, {
      redirect: 'manual', headers: { Cookie: String(begin.headers.get('set-cookie')).split(';')[0] },
    });
    const destination = new URL(callback.headers.get('location')!);
    assert.equal(destination.origin, new URL(base).origin);
    assert.equal(destination.pathname, '/connected-accounts');
  }
  for (const redirect of ['https://host.test/wrong', 'https://user:pass@host.test/api/integrations/oauth/callback', 'https://host.test/api/integrations/oauth/callback?unexpected=1', 'http://public.test/api/integrations/oauth/callback', 'http://localhost:3000/api/integrations/oauth/callback']) {
    process.env.TIKTOK_REDIRECT_URI = redirect;
    const response = await request('/tiktok/authorize', { method: 'POST', body: '{}' });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('set-cookie'), null);
  }
  assert.equal(calls, 0);
});

test('local external-integration restrictions remain enforced without calling a provider', async t => {
  await fixture(t, (async () => assert.fail('local environment must not call a provider')) as typeof fetch);
  process.env.CLICKO_LOCAL_OWNER_MODE = 'true';
  assert.equal(socialExternalIntegrationsEnabled(), false);
  await assert.rejects(providerJson((async () => assert.fail('must not call')) as typeof fetch, 'https://provider.example'), /DEV_EXTERNAL_INTEGRATION_DISABLED/);
});

test('social validation can disable the automatic publisher timer independently of OAuth', t => {
  const previousMode = process.env.NODE_ENV;
  const previousSetting = process.env.SOCIAL_SCHEDULER_ENABLED;
  try {
    process.env.NODE_ENV = 'development';
    process.env.SOCIAL_SCHEDULER_ENABLED = 'false';
    t.mock.method(globalThis, 'setInterval', () => { throw new Error('UNEXPECTED_AUTOMATIC_PUBLISHER'); });
    assert.doesNotThrow(() => createIntegrationsRouter({
      repository: new SocialIntegrationRepository(null),
      fetch: (async () => assert.fail('configuration must not contact a provider')) as typeof fetch,
    }));
  } finally {
    if (previousMode === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousMode;
    if (previousSetting === undefined) delete process.env.SOCIAL_SCHEDULER_ENABLED; else process.env.SOCIAL_SCHEDULER_ENABLED = previousSetting;
  }
});

test('member scope is enforced before profile, resource, refresh, sync and disconnect operations', async t => {
  let calls = 0;
  const { base, request, add } = await fixture(t, (async () => { calls++; assert.fail('forbidden profile must not reach provider'); }) as typeof fetch);
  const account = add('tiktok', 'restricted');
  const governance = base.replace('/api/integrations', '/api/governance');
  const invited = await fetch(`${governance}/invites`, { method: 'POST', headers, body: JSON.stringify({
    name: 'Restricted fixture', email: 'restricted@example.test', role: 'social_media', reserveSeat: true,
    modules: ['connected-accounts'], scope: { allClients: true, allSocialAccounts: false, socialAccountIds: [] },
  }) });
  assert.equal(invited.status, 201);
  const member = await invited.json();
  assert.equal((await fetch(`${governance}/invites/accept`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: member.developmentInviteToken, password: 'ValidPass1' }) })).status, 200);
  const memberHeaders = { 'x-user-id': member.id };
  for (const action of ['test', 'refresh', 'sync', 'disconnect']) {
    assert.equal((await request(`/tiktok/${action}`, { method: 'POST', headers: memberHeaders, body: JSON.stringify({ connectionId: account.id }) })).status, 403);
  }
  for (const action of ['resources', 'status']) assert.equal((await request(`/tiktok/${action}?connectionId=${account.id}`, { headers: memberHeaders })).status, 403);
  assert.deepEqual((await (await request('/tiktok/status', { headers: memberHeaders })).json()).connections, []);
  assert.equal(calls, 0);
});

test('concurrent refresh requests share one token rotation and preserve an omitted refresh token', async t => {
  let calls = 0;
  let entered!: () => void;
  let release!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const blocked = new Promise<void>(resolve => { release = resolve; });
  t.after(() => release());
  const { request, repository, add } = await fixture(t, (async (_input: string | URL | Request, init?: RequestInit) => {
    calls++;
    assert.equal(new URLSearchParams(String(init?.body)).get('refresh_token'), 'refresh-first');
    entered();
    await blocked;
    return json({ access_token: 'rotated', expires_in: 3600, scope: 'user.info.basic' });
  }) as typeof fetch);
  const account = add('tiktok', 'first');
  let secondEntered!: () => void;
  const secondRead = new Promise<void>(resolve => { secondEntered = resolve; });
  const originalList = repository.list.bind(repository);
  let reads = 0;
  repository.list = (...args: Parameters<typeof originalList>) => {
    const result = originalList(...args);
    if (args[1] === 'tiktok' && ++reads === 2) secondEntered();
    return result;
  };
  const body = JSON.stringify({ connectionId: account.id });
  const first = request('/tiktok/refresh', { method: 'POST', body });
  await started;
  const second = request('/tiktok/refresh', { method: 'POST', body });
  // Observe the second handler reading its account before releasing the
  // provider response. No wall-clock sleep: slow CI must not serialize the test.
  await secondRead;
  await new Promise<void>(resolve => setImmediate(resolve));
  release();
  assert.deepEqual((await Promise.all([first, second])).map(response => response.status), [200, 200]);
  assert.equal(calls, 1);
  assert.ok(repository.list({ ownerType: 'workspace', ownerId: 'ws-1' })[0].refreshTokenEncrypted);
});

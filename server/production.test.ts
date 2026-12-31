import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProductionEnvironment, youtubeTrialRoute, trialHandoff } from './production';

test('public preview limits calendar and analytics access to exact read routes', () => {
  for (const path of ['/integrations/publications/scheduled', '/integrations/analytics/snapshots',
    '/integrations/connections/social-123/analytics']) {
    assert.equal(youtubeTrialRoute(path, 'GET'), true);
    for (const method of ['POST', 'PATCH', 'DELETE', 'PUT']) assert.equal(youtubeTrialRoute(path, method), false);
  }
  for (const path of ['/integrations/publications/schedule', '/integrations/connections/../analytics',
    '/integrations/publications/scheduled/job', '/integrations/youtube/publish'])
    assert.equal(youtubeTrialRoute(path, 'GET'), false);
});
import express from 'express';
import { once } from 'node:events';

test('Meta preview requires complete credentials and cannot publish', () => {
  const meta = {META_APP_ID:'test',META_APP_SECRET:'fixture',META_REDIRECT_URI:'https://example.test/api/integrations/oauth/callback'};
  for (const id of ['facebook','instagram']) {
    const base = '/integrations/'+id+'/';
    for (const key of Object.keys(meta)) withEnvironment({...meta,[key]:undefined},()=>assert.equal(youtubeTrialRoute(base+'authorize'),false));
    withEnvironment(meta,()=>{
      for (const op of ['authorize','status','sync','test','refresh','disconnect']) assert.ok(youtubeTrialRoute(base+op));
      for (const op of ['publish','schedule','publish/now']) assert.equal(youtubeTrialRoute(base+op),false);
      assert.equal(youtubeTrialRoute(base+'linked-profile'),id==='instagram');
    });
  }
});

test('trial handoff serves liveness only while the previous instance owns identity', async t => {
  const app = express();
  app.use(trialHandoff);
  const server = app.listen(0,'127.0.0.1');
  t.after(() => {server.close();});
  await once(server,'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = 'http://127.0.0.1:'+address.port;
  const health = await fetch(base+'/api/health');
  assert.deepEqual(await health.json(), {status:'starting',ready:false});
  for (const path of ['/api/ready/youtube','/api/governance/auth/session','/api/integrations/tiktok/authorize']) {
    const response = await fetch(base+path,{method:path.endsWith('authorize')?'POST':'GET'});
    assert.equal(response.status,503);
    assert.equal(response.headers.get('cache-control'),'no-store');
  }
});

const keys = [
  'THREADS_APP_ID', 'THREADS_APP_SECRET', 'THREADS_REDIRECT_URI',
  'LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'LINKEDIN_REDIRECT_URI',
  'X_CLIENT_ID', 'X_CLIENT_SECRET', 'X_REDIRECT_URI',
  'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REDIRECT_URI',
  'CLICKO_YOUTUBE_TRIAL', 'RENDER_EXTERNAL_HOSTNAME',
  'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI',
  'AUTH_DATABASE_URL','AUTH_MIGRATION_DATABASE_URL','AUTH_EMAIL_VERIFICATION_REQUIRED','AUTH_MAIL_VALIDATED',
  'NODE_ENV', 'PUBLIC_APP_URL', 'SOCIAL_STORAGE_DRIVER', 'SOCIAL_DATABASE_URL',
  'SOCIAL_DATABASE_SSL', 'SOCIAL_TOKEN_ENCRYPTION_KEY', 'META_APP_ID',
  'META_APP_SECRET', 'META_REDIRECT_URI',
  'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_SOLO', 'STRIPE_PRICE_TEAM', 'STRIPE_PRICE_BUSINESS',
];

test('Threads preview needs dedicated credentials and excludes writes', () => {
  const env = { THREADS_APP_ID:'fixture', THREADS_APP_SECRET:'fixture', THREADS_REDIRECT_URI:'https://clicko-studios-previa.vercel.app/api/integrations/oauth/callback' };
  for (const key of Object.keys(env)) withEnvironment({...env,[key]:undefined}, () => {
    assert.equal(youtubeTrialRoute('/integrations/threads/authorize'), false);
  });
  withEnvironment(env, () => {
    for (const op of ['authorize','status','sync','test','refresh','disconnect']) assert.ok(youtubeTrialRoute('/integrations/threads/'+op));
    for (const op of ['publish','schedule','publish/now']) assert.equal(youtubeTrialRoute('/integrations/threads/'+op), false);
  });
});

test('LinkedIn stays suspended even with complete credentials', () => {
  const env = { LINKEDIN_CLIENT_ID:'fixture', LINKEDIN_CLIENT_SECRET:'fixture', LINKEDIN_REDIRECT_URI:'https://clicko-studios-previa.vercel.app/api/integrations/oauth/callback' };
  for (const key of Object.keys(env)) withEnvironment({...env,[key]:undefined}, () => {
    assert.equal(youtubeTrialRoute('/integrations/linkedin/authorize'), false);
  });
  withEnvironment(env, () => {
    for (const op of ['authorize','status','sync','test','refresh','disconnect']) assert.ok(!youtubeTrialRoute('/integrations/linkedin/'+op));
    for (const op of ['publish','schedule','publish/now']) assert.equal(youtubeTrialRoute('/integrations/linkedin/'+op), false);
  });
});

test('X preview requires all credentials and never enables publishing', () => {
  const env = { X_CLIENT_ID:'fixture', X_CLIENT_SECRET:'fixture', X_REDIRECT_URI:'https://clicko-studios-previa.vercel.app/api/integrations/oauth/callback' };
  for (const key of Object.keys(env)) withEnvironment({...env,[key]:undefined}, () => {
    assert.equal(youtubeTrialRoute('/integrations/x/authorize'), false);
  });
  withEnvironment(env, () => {
    for (const op of ['authorize','status','sync','test','refresh','disconnect']) assert.ok(youtubeTrialRoute('/integrations/x/'+op));
    for (const op of ['publish','schedule','publish/now']) assert.equal(youtubeTrialRoute('/integrations/x/'+op), false);
  });
});

function withEnvironment(values: Record<string, string | undefined>, action: () => void) {
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  try {
    keys.forEach(key => delete process.env[key]);
    Object.entries(values).forEach(([key, value]) => value === undefined ? delete process.env[key] : process.env[key] = value);
    action();
  } finally {
    previous.forEach((value, key) => value === undefined ? delete process.env[key] : process.env[key] = value);
  }
}

const valid = {
  AUTH_DATABASE_URL: 'postgresql://database.example.test/identity',
  NODE_ENV: 'production',
  PUBLIC_APP_URL: 'https://app.example.test',
  SOCIAL_STORAGE_DRIVER: 'postgres',
  SOCIAL_DATABASE_URL: 'postgresql://database.example.test/clicko',
  SOCIAL_DATABASE_SSL: 'require',
  SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 5).toString('base64url'),
};

test('production environment accepts a secure PostgreSQL configuration', () => {
  withEnvironment(valid, () => assert.doesNotThrow(validateProductionEnvironment));
});

test('isolated YouTube trial needs the designated hosts and excludes publishing, checkout and Studios', () => {
  const app = 'https://clicko-studios-previa.vercel.app';
  const trial = {...valid, PUBLIC_APP_URL:app, CLICKO_YOUTUBE_TRIAL:'true', RENDER_EXTERNAL_HOSTNAME:'clicko-studios.onrender.com',
    GOOGLE_CLIENT_ID:'test', GOOGLE_CLIENT_SECRET:'fixture', GOOGLE_REDIRECT_URI:app+'/api/integrations/oauth/callback'};
  withEnvironment(trial, () => assert.doesNotThrow(validateProductionEnvironment));
  for (const key of ['GOOGLE_CLIENT_ID','RENDER_EXTERNAL_HOSTNAME','PUBLIC_APP_URL'])
    withEnvironment({...trial,[key]:undefined}, () => assert.throws(validateProductionEnvironment,/YOUTUBE_TRIAL_CONFIGURATION_INVALID/));
  for (const path of ['/integrations/youtube/authorize','/integrations/oauth/callback','/governance/billing/catalog','/governance/billing/status','/governance/billing/free','/ready/youtube'])
    assert.ok(youtubeTrialRoute(path));
  for (const path of ['/integrations/youtube/publish','/integrations/facebook/authorize','/governance/billing/checkout','/v1/studios/v1','/development','/integrations/youtube/sync/../publish'])
    assert.equal(youtubeTrialRoute(path),false);
});

test('TikTok trial requires configured credentials and blocks publishing', () => {
  withEnvironment({}, () => assert.equal(youtubeTrialRoute('/integrations/tiktok/authorize'), false));
  withEnvironment({TIKTOK_CLIENT_KEY:'fixture', TIKTOK_CLIENT_SECRET:'fixture', TIKTOK_REDIRECT_URI:'https://clicko-studios-previa.vercel.app/api/integrations/oauth/callback'}, () => {
    for (const operation of ['authorize','status','sync','test','refresh','disconnect'])
      assert.ok(youtubeTrialRoute('/integrations/tiktok/'+operation));
    assert.equal(youtubeTrialRoute('/integrations/tiktok/publish'), false);
  });
});

test('YouTube production preflight requires the matching callback and a working token cipher', () => {
  const youtube = { ...valid, GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'fixture',
    GOOGLE_REDIRECT_URI: valid.PUBLIC_APP_URL + '/api/integrations/oauth/callback' };
  withEnvironment(youtube, () => assert.doesNotThrow(validateProductionEnvironment));
  withEnvironment({ ...youtube, SOCIAL_TOKEN_ENCRYPTION_KEY: undefined }, () =>
    assert.throws(validateProductionEnvironment, /SOCIAL_TOKEN_ENCRYPTION_KEY_REQUIRED/));
  withEnvironment({ ...youtube, SOCIAL_TOKEN_ENCRYPTION_KEY: 'invalid' }, () =>
    assert.throws(validateProductionEnvironment, /SOCIAL_TOKEN_ENCRYPTION_KEY_INVALID/));
  withEnvironment({ ...youtube, GOOGLE_REDIRECT_URI: valid.PUBLIC_APP_URL }, () =>
    assert.throws(validateProductionEnvironment, /GOOGLE_REDIRECT_URI_MISMATCH/));
});

test('identity requires a distinct database, runtime credentials and validated delivery when required',()=>{
  withEnvironment({...valid,AUTH_DATABASE_URL:'postgresql://other@database.example.test:5432/clicko'},()=>assert.throws(validateProductionEnvironment,/SEPARATION_REQUIRED/));
  withEnvironment({...valid,AUTH_MIGRATION_DATABASE_URL:valid.AUTH_DATABASE_URL},()=>assert.throws(validateProductionEnvironment,/MIGRATION_ROLE_FORBIDDEN/));
  withEnvironment({...valid,AUTH_EMAIL_VERIFICATION_REQUIRED:'true'},()=>assert.throws(validateProductionEnvironment,/AUTH_MAIL_NOT_VALIDATED/));
});

test('production environment rejects localhost and a non-PostgreSQL store', () => {
  withEnvironment({ ...valid, PUBLIC_APP_URL: 'http://localhost:3000', SOCIAL_STORAGE_DRIVER: 'json' }, () => {
    assert.throws(validateProductionEnvironment, /PUBLIC_APP_URL_HTTPS_REQUIRED.*PUBLIC_APP_URL_PUBLIC_HOST_REQUIRED.*SOCIAL_STORAGE_DRIVER_POSTGRES_REQUIRED/);
  });
});

test('production environment rejects partial provider credentials and callback drift', () => {
  withEnvironment({ ...valid, META_APP_ID: 'configured', META_APP_SECRET: 'configured', META_REDIRECT_URI: 'https://other.example.test/api/integrations/oauth/callback' }, () => {
    assert.throws(validateProductionEnvironment, /META_REDIRECT_URI_MISMATCH/);
  });
  withEnvironment({ ...valid, META_APP_ID: 'configured' }, () => {
    assert.throws(validateProductionEnvironment, /META_OAUTH_CONFIGURATION_INCOMPLETE/);
  });
});

test('production environment rejects a partial billing configuration', () => {
  withEnvironment({ ...valid, STRIPE_SECRET_KEY: 'configured' }, () => {
    assert.throws(validateProductionEnvironment, /STRIPE_BILLING_CONFIGURATION_INCOMPLETE/);
  });
  withEnvironment({ ...valid, STRIPE_SECRET_KEY: 'configured', STRIPE_WEBHOOK_SECRET: 'configured', STRIPE_PRICE_SOLO: 'price_solo', STRIPE_PRICE_TEAM: 'price_team', STRIPE_PRICE_BUSINESS: 'price_business' }, () => {
    assert.doesNotThrow(validateProductionEnvironment);
  });
});

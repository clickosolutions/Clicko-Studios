import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import express from 'express';
import { assertRuntimeEnvironment, trustedProxySetting, apiWriteBoundary, frontendFiles, safeHttpError, themeBootstrapHash } from './http';
import { LocalRateStore, requestRateLimiter } from './rateLimit';
import { securityHeaders } from '../production';

test('bundled server cannot accidentally run as development and proxy trust is explicit', () => {
  assert.throws(() => assertRuntimeEnvironment(path.resolve('dist'), { NODE_ENV: 'development' }), /REQUIRES_PRODUCTION/);
  assert.throws(() => assertRuntimeEnvironment(path.resolve('dist'), {}), /REQUIRES_PRODUCTION/);
  assert.doesNotThrow(() => assertRuntimeEnvironment(path.resolve('dist'), { NODE_ENV: 'production' }));
  assert.equal(trustedProxySetting(), false);
  assert.deepEqual(trustedProxySetting('loopback,10.20.0.0/24'), ['loopback', '10.20.0.0/24']);
  for (const value of ['true', '1', '0', '*', 'loopback,']) assert.throws(() => trustedProxySetting(value));
});

test('production rejects plaintext API access and accepts HTTPS only from the configured trusted proxy',async t=>{
  const previous=process.env.NODE_ENV;process.env.NODE_ENV='production';
  const app=express();app.set('trust proxy','loopback');app.use(securityHeaders);app.use((_req,res)=>res.json({ok:true}));
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));
  t.after(async()=>{if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;await new Promise<void>(resolve=>server.close(()=>resolve()));});
  const base=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
  assert.equal((await fetch(base+'/api/governance/auth/session')).status,426);
  assert.equal((await fetch(base+'/api/health')).status,200);
  const secure=await fetch(base+'/api/governance/auth/session',{headers:{'x-forwarded-proto':'https'}});
  assert.equal(secure.status,200);assert.match(secure.headers.get('content-security-policy') || '',/script-src 'self'/);assert.match(secure.headers.get('strict-transport-security') || '',/31536000/);
});

test('real HTTP frontend never serves server bundles, source maps or HTML for absent API/assets', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'clicko-public-test-'));
  for (const name of ['server.js', 'server.js.map', 'attachmentWorker.cjs']) writeFileSync(path.join(folder, name), 'PRIVATE_SENTINEL');
  writeFileSync(path.join(folder, 'index.html'), '<h1>Controlled frontend fixture</h1>');
  const app = express(); app.use(frontendFiles(folder));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); rmSync(folder, { recursive: true }); });
  const base = `http://127.0.0.1:${(server.address() as {port:number}).port}`;
  for (const name of ['/server.js', '/server.js.map', '/%73erver.js', '/attachmentWorker.cjs', '/missing.js', '/api/missing']) {
    const response = await fetch(base + name);
    assert.equal(response.status, 404, name);
    assert.doesNotMatch(await response.text(), /PRIVATE_SENTINEL|<h1>/);
  }
  assert.equal((await fetch(base + '/dashboard', { headers: { Accept: 'text/html' } })).status, 200);
  assert.equal((await fetch(base + '/dashboard')).headers.get('cache-control'), 'no-cache');
});

test('API origin boundary rejects null, scheme drift and same-site subdomains; errors hide request bodies', async t => {
  const app = express(); app.use('/api', apiWriteBoundary, express.json({ limit: 100 }));
  app.post('/api/action', (_req, res) => res.json({ ok: true }));
  app.use(safeHttpError);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as {port:number}).port}`;
  for (const headers of [{ origin: 'null' }, { origin: base.replace('http:', 'https:') }, { 'sec-fetch-site': 'same-site' }, { origin: base + '/path' }])
    assert.equal((await fetch(base + '/api/action', { method: 'POST', headers })).status, 403);
  assert.equal((await fetch(base + '/api/action', { method: 'POST', headers: { origin: base } })).status, 200);
  const malformed = await fetch(base + '/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"PRIVATE_SENTINEL":' });
  assert.equal(malformed.status, 400); assert.doesNotMatch(await malformed.text(), /PRIVATE_SENTINEL|SyntaxError|stack/);
});

test('rate limits are enforced over HTTP with reset, retry header and fail-closed safety errors', async t => {
  let now = Date.now(); const store = new LocalRateStore(() => now);
  const app = express(); app.use(requestRateLimiter(store, 'offline-controlled-secret-at-least-32-characters'));
  app.post('/governance/auth/login', (_req, res) => res.json({ fixture: true }));
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const url = `http://127.0.0.1:${(server.address() as {port:number}).port}/governance/auth/login`;
  for (let i = 0; i < 30; i++) assert.equal((await fetch(url, { method: 'POST' })).status, 200);
  const denied = await fetch(url, { method: 'POST' }); assert.equal(denied.status, 429); assert.ok(Number(denied.headers.get('retry-after')) > 0);
  now += 901000; assert.equal((await fetch(url, { method: 'POST' })).status, 200);
  const failing = express(); failing.use(requestRateLimiter({ async consume() { throw new Error('secret-fixture'); } }, 'offline-controlled-secret-at-least-32-characters'));
  const other = failing.listen(0, '127.0.0.1'); await new Promise<void>(resolve => other.once('listening', resolve));
  t.after(() => new Promise<void>(resolve => other.close(() => resolve())));
  const failure = await fetch(`http://127.0.0.1:${(other.address() as {port:number}).port}/action`);
  assert.equal(failure.status, 503); assert.doesNotMatch(await failure.text(), /secret-fixture/);
});

test('first-paint inline theme script has a restrictive CSP hash', () => {
  assert.match(themeBootstrapHash(path.resolve('public/theme-bootstrap.js')), /^sha256-[A-Za-z0-9+/]{43}=$/);
});

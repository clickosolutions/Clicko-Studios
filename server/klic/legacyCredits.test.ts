import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { authenticate, createGovernanceRouter } from '../governance';
import { debitLegacyKlicCredit } from './legacyCredits';

test('legacy generation spends one KLIC credit per admitted request and stops at the plan limit', async t => {
  const app = express();
  app.use(express.json());
  app.use('/api/governance', createGovernanceRouter({ dataFile: null }));
  let providerCalls = 0;
  app.post('/api/ai/generate-copy', authenticate, (req, res) => {
    if (!debitLegacyKlicCredit(req, res)) return;
    providerCalls += 1;
    res.json({ copy: 'ok' });
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const headers = { 'x-workspace-id': 'ws-1', 'x-user-id': 'usr-master', 'content-type': 'application/json' };
  const used = async () => {
    const pool = await (await fetch(base + '/api/governance/usage', { headers })).json() as { resources: { klic_credits: { used: number; limit: number } } };
    return pool.resources.klic_credits;
  };

  assert.equal((await fetch(base + '/api/ai/generate-copy', { method: 'POST' })).status, 401);
  const before = await used();
  assert.equal((await fetch(base + '/api/ai/generate-copy', { method: 'POST', headers, body: '{}' })).status, 200);
  assert.equal((await used()).used, before.used + 1);
  assert.equal(providerCalls, 1);

  const remaining = before.limit - before.used - 1;
  assert.equal((await fetch(base + '/api/governance/usage/consume', { method: 'POST', headers, body: JSON.stringify({ resource: 'klic_credits', amount: remaining }) })).status, 200);
  const refused = await fetch(base + '/api/ai/generate-copy', { method: 'POST', headers, body: '{}' });
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).code, 'USAGE_POOL_EXHAUSTED');
  assert.equal(providerCalls, 1);
});

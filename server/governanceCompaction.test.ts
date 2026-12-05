import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { compactGovernanceState, createGovernanceRouter } from './governance';

test('Compaction drops expired sessions and keeps live ones', async t => {
  const previousVerification = process.env.AUTH_EMAIL_VERIFICATION_REQUIRED;
  process.env.AUTH_EMAIL_VERIFICATION_REQUIRED = 'false';
  const app = express();
  app.use(express.json());
  app.use('/api/governance', createGovernanceRouter({ dataFile: null }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    process.env.AUTH_EMAIL_VERIFICATION_REQUIRED = previousVerification;
  });
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/governance`;
  const signup = await fetch(base + '/auth/signup', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Carla Compactação', email: 'compactacao@example.test', password: 'SenhaForte9', confirmation: 'SenhaForte9', termsAccepted: true, privacyAccepted: true }),
  });
  assert.equal(signup.status, 201, await signup.clone().text());
  const cookie = signup.headers.get('set-cookie')!.split(';')[0];
  const session = () => fetch(base + '/auth/session', { headers: { cookie } });

  compactGovernanceState();
  assert.equal((await session()).status, 200);

  compactGovernanceState(Date.now() + 400 * 86_400_000);
  assert.equal((await session()).status, 401);
});

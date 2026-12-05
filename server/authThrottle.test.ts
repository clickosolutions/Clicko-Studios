import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createGovernanceRouter } from './governance';

// Runs in its own process, so these throttle windows do not affect other suites.
test('signup is throttled before revealing an existing e-mail, and login limits spraying per IP', async t => {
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
  const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  const seeded = { name: 'Pedro Henrique', email: 'pedro.henrique@gmail.com', password: 'SenhaForte9', confirmation: 'SenhaForte9', termsAccepted: true, privacyAccepted: true };
  for (let attempt = 1; attempt <= 8; attempt += 1) assert.equal((await post('/auth/signup', seeded)).status, 409, `attempt ${attempt}`);
  assert.equal((await post('/auth/signup', seeded)).status, 429);

  for (let attempt = 1; attempt <= 100; attempt += 1) {
    assert.equal((await post('/auth/login', { email: `spray-${attempt}@example.test`, password: 'SenhaForte9' })).status, 401, `attempt ${attempt}`);
  }
  assert.equal((await post('/auth/login', { email: 'spray-101@example.test', password: 'SenhaForte9' })).status, 429);
});

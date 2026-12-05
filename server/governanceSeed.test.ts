import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

// The demonstration seed is decided when the module loads, so each environment
// runs in its own process. A free signup with the seed owner's e-mail succeeds
// only when the seeded identities are absent.
function signupStatusWith(nodeEnv: string | undefined) {
  const governance = path.join(__dirname, 'governance');
  const script = `
    const express = require('express');
    const { createGovernanceRouter } = require(${JSON.stringify(governance)});
    const app = express();
    app.use(express.json());
    app.use('/g', createGovernanceRouter({ dataFile: null }));
    const server = app.listen(0, '127.0.0.1', async () => {
      const body = { name: 'Pedro Henrique', email: 'pedro.henrique@gmail.com', password: 'SenhaForte9', confirmation: 'SenhaForte9', termsAccepted: true, privacyAccepted: true };
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/g/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      process.stdout.write(String(response.status));
      server.close();
    });
  `;
  const env: NodeJS.ProcessEnv = { ...process.env, CLICKO_DEV_MODE: 'false', CLICKO_DEV_AUTH_BYPASS: 'false', AUTH_EMAIL_VERIFICATION_REQUIRED: 'false' };
  if (nodeEnv === undefined) delete env.NODE_ENV; else env.NODE_ENV = nodeEnv;
  const result = spawnSync(process.execPath, ['-e', script], { env, encoding: 'utf8', timeout: 30_000 });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

test('demonstration identities load only in development and test', () => {
  assert.equal(signupStatusWith('test'), '409');
  assert.equal(signupStatusWith('development'), '409');
  assert.equal(signupStatusWith('production'), '201');
  assert.equal(signupStatusWith(undefined), '201');
});

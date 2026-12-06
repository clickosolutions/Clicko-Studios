import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
test('actual bundled entrypoint refuses a development boot before listening',()=>{
  assert.ok(existsSync(path.join(root,'dist/server.js')),'Run build before this test');
  const result=spawnSync(process.execPath,['dist/server.js'],{cwd:root,timeout:15000,encoding:'utf8',env:{...process.env,NODE_ENV:'development',CLICKO_DEV_MODE:'false',CLICKO_LOCAL_OWNER_MODE:'false'}});
  assert.equal(result.status,1);assert.match(result.stderr,/BUNDLED_SERVER_REQUIRES_PRODUCTION/);assert.doesNotMatch(result.stdout,/Server running/);
});
test('production launcher cannot bypass the Vercel/durable-governance gate',()=>{
  const result=spawnSync(process.execPath,['scripts/start-production.mjs'],{cwd:root,timeout:15000,encoding:'utf8',env:{...process.env,NODE_ENV:'development',VERCEL:'1',PUBLIC_APP_URL:'http://localhost:3000',CLICKO_PERSISTENT_DATA_DIR:'',CLICKO_DEV_MODE:'false',CLICKO_LOCAL_OWNER_MODE:'false',CLICKO_DEV_AUTH_BYPASS:'false'}});
  assert.equal(result.status,1);assert.match(result.stderr,/CLICKO_STARTUP_FAILED/);assert.doesNotMatch(result.stdout,/Server running/);
});

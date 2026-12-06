import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const project=fileURLToPath(new URL('..',import.meta.url));
test('local direct access and restored login use the same existing launcher',()=>{
  const {scripts}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
  assert.equal(scripts['dev:direct'],'node scripts/social-validation.mjs');
  assert.equal(scripts['dev:login'],scripts['dev:direct']+' --require-login');
});
test('both temporary local entry points refuse production before starting services',()=>{
  for(const args of [[],['--require-login']]){
    const result=spawnSync(process.execPath,['scripts/social-validation.mjs',...args],{
      cwd:project,env:{...process.env,NODE_ENV:'production'},encoding:'utf8',timeout:10000,windowsHide:true,
    });
    assert.equal(result.error,undefined);
    assert.notEqual(result.status,0);
    assert.match(result.stderr,/SOCIAL_VALIDATION_LOCAL_ONLY/);
    assert.doesNotMatch(result.stdout,/Validação social local:/);
  }
});

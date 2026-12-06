import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {backupKey,createBackup,restoreBackup} from './data-backup.mjs';

test('encrypted backup restores exact controlled data to a new directory without changing its source',async t=>{
  const root=mkdtempSync(path.join(tmpdir(),'clicko-backup-fixture-'));t.after(()=>rmSync(root,{recursive:true}));
  const source=path.join(root,'source'), destination=path.join(root,'backups');mkdirSync(source);mkdirSync(path.join(source,'conversations'));
  const original=JSON.stringify({projects:[{id:'declared-test-project',name:'Controlled recovery fixture'}]});
  writeFileSync(path.join(source,'operations.json'),original);writeFileSync(path.join(source,'conversations','test.json'),'PRIVATE_SENTINEL');
  const key=backupKey(randomBytes(32).toString('base64url'));
  const saved=await createBackup({source,destination,key,maintenance:true});assert.equal(saved.files,2);
  assert.ok(!readFileSync(path.join(saved.directory,'manifest.enc')).includes(Buffer.from('projects')));
  const target=path.join(root,'restored');assert.equal((await restoreBackup({backup:saved.directory,target,key})).verified,true);
  assert.equal(readFileSync(path.join(target,'operations.json'),'utf8'),original);
  assert.equal(readFileSync(path.join(source,'operations.json'),'utf8'),original);
  assert.equal(readFileSync(path.join(target,'conversations','test.json'),'utf8'),'PRIVATE_SENTINEL');
  assert.equal(existsSync(target+'.restore-verified.json'),true);
  const second=await createBackup({source:target,destination,key,maintenance:true});
  assert.equal((await restoreBackup({backup:second.directory,target:path.join(root,'restored-again'),key})).verified,true);
  await assert.rejects(()=>restoreBackup({backup:saved.directory,target,key}),/NEW_DIRECTORY/);
});
test('backup requires quiesced writers; wrong key or ciphertext corruption never verifies a restore',async t=>{
  const root=mkdtempSync(path.join(tmpdir(),'clicko-backup-fixture-'));t.after(()=>rmSync(root,{recursive:true}));
  const source=path.join(root,'source');mkdirSync(source);writeFileSync(path.join(source,'data.json'),'Controlled fixture');
  const key=randomBytes(32),destination=path.join(root,'backups');
  await assert.rejects(()=>createBackup({source,destination,key}),/MAINTENANCE/);
  const saved=await createBackup({source,destination,key,maintenance:true});
  const wrong=path.join(root,'wrong-key');await assert.rejects(()=>restoreBackup({backup:saved.directory,target:wrong,key:randomBytes(32)}));assert.equal(existsSync(wrong),false);
  const file=path.join(saved.directory,'000000.enc'),bytes=readFileSync(file);bytes[24]^=1;writeFileSync(file,bytes);
  const target=path.join(root,'tampered');await assert.rejects(()=>restoreBackup({backup:saved.directory,target,key}));assert.equal(existsSync(target+'.restore-verified.json'),false);
  writeFileSync(path.join(source,'data.lock'),'Controlled active lock');await assert.rejects(()=>createBackup({source,destination,key,maintenance:true}),/QUIESCED/);
});

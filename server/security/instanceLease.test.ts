import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import { acquireInstanceLease } from './instanceLease';
test('single-instance lease refuses a second writer and never clears another owner lock',t=>{
  const root=mkdtempSync(path.join(tmpdir(),'clicko-instance-test-'));t.after(()=>rmSync(root,{recursive:true}));
  const release=acquireInstanceLease(root);assert.throws(()=>acquireInstanceLease(root),/INSTANCE_LOCKED/);
  release();release();const second=acquireInstanceLease(root);
  writeFileSync(path.join(root,'.clicko-instance.lock'),JSON.stringify({token:'different-controlled-owner'}));second();
  assert.throws(()=>acquireInstanceLease(root),/INSTANCE_LOCKED/);
});

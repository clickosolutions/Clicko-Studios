import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {LocalOperationsRepository} from './repository';
import {OperationsService,type OperationActor} from './service';
import type {WorkspaceMember} from '../../src/types';

function fixture(t:TestContext){
  const parent=path.resolve(tmpdir()),directory=mkdtempSync(path.join(parent,'clicko-integrity-stress-'));
  t.after(()=>{if(path.dirname(directory)===parent && path.basename(directory).startsWith('clicko-integrity-stress-'))rmSync(directory,{recursive:true});});
  const filename=path.join(directory,'operations.json'),repository=new LocalOperationsRepository(filename);
  const actor:OperationActor={workspaceId:'isolated-workspace',accountType:'company',user:{id:'fixture-owner',workspaceId:'isolated-workspace',name:'Declared QA owner',role:'master',status:'active',modules:['workspace']} as WorkspaceMember};
  const service=new OperationsService(repository,{clientOwned:(w,id)=>w===actor.workspaceId && id==='fixture-client',members:()=>[actor.user]});
  return {filename,repository,actor,service};
}

test('120 concurrent project creations and 64 competing task revisions preserve the one winning update on disk',async t=>{
  const f=fixture(t),timings:number[]=[];
  const projects=await Promise.all(Array.from({length:120},async(_,i)=>{
    const start=performance.now();const result=await f.service.createProject(f.actor,{name:`Declared concurrent fixture ${i}`});timings.push(performance.now()-start);return result;
  }));
  assert.equal(new Set(projects.map(row=>row.id)).size,120);
  const task=await f.service.createTask(f.actor,projects[0].id,{title:'CAS stress fixture'});
  const results=await Promise.allSettled(Array.from({length:64},(_,i)=>f.service.updateTask(f.actor,task.id,{expectedRevision:1,title:`Candidate ${i}`})));
  assert.equal(results.filter(row=>row.status==='fulfilled').length,1);
  assert.ok(results.filter(row=>row.status==='rejected').every(row=>(row as PromiseRejectedResult).reason.code==='REVISION_CONFLICT'));
  const restored=await new LocalOperationsRepository(f.filename).read(f.actor.workspaceId);
  assert.equal(restored.projects.length,120);assert.equal(restored.tasks[0].revision,2);assert.equal(restored.tasks[0].title,'Candidate 0');
  timings.sort((a,b)=>a-b);t.diagnostic(JSON.stringify({adapter:'real-local-disk',calls:120,p50Ms:Math.round(timings[60]),p95Ms:Math.round(timings[114]),rssMiB:Math.round(process.memoryUsage().rss/1024**2),scope:'single-process fixture, not a production load SLA'}));
});

test('a failed locked-disk write never acknowledges a new task or leaks it into memory',async t=>{
  const f=fixture(t),project=await f.service.createProject(f.actor,{name:'Failure recovery fixture'});
  const before=readFileSync(f.filename,'utf8');writeFileSync(f.filename+'.lock','declared-test-lock');
  await assert.rejects(()=>f.service.createTask(f.actor,project.id,{title:'Must not be acknowledged'}));
  assert.equal((await f.repository.read(f.actor.workspaceId)).tasks.length,0);assert.equal(readFileSync(f.filename,'utf8'),before);
  assert.equal(readFileSync(f.filename+'.lock','utf8'),'declared-test-lock');unlinkSync(f.filename+'.lock');
  const task=await f.service.createTask(f.actor,project.id,{title:'Confirmed after recovery'});
  assert.equal((await new LocalOperationsRepository(f.filename).read(f.actor.workspaceId)).tasks[0].id,task.id);
});

test('invalid orphan and cross-client task relationships cannot replace the last valid snapshot',async t=>{
  const f=fixture(t),project=await f.service.createProject(f.actor,{name:'Referential fixture',clientId:'fixture-client'});
  await f.service.createTask(f.actor,project.id,{title:'Preserved task'});
  const before=readFileSync(f.filename,'utf8');
  await assert.rejects(()=>f.repository.change(f.actor.workspaceId,row=>{row.tasks[0].projectId='foreign-project';return null;}),/INVALID_SCHEMA/);
  await assert.rejects(()=>f.repository.change(f.actor.workspaceId,row=>{row.tasks[0].clientId='foreign-client';return null;}),/INVALID_SCHEMA/);
  assert.equal(readFileSync(f.filename,'utf8'),before);assert.equal((await f.repository.read(f.actor.workspaceId)).tasks[0].projectId,project.id);
});

test('40 concurrently active workspaces cannot retrieve another workspace project or task ID',async t=>{
  const f=fixture(t);
  const rows=await Promise.all(Array.from({length:40},async(_,i)=>{
    const actor={...f.actor,workspaceId:`fixture-w-${i}`,user:{...f.actor.user,workspaceId:`fixture-w-${i}`,id:`fixture-user-${i}`}};
    const project=await f.service.createProject(actor,{name:`Fixture workspace ${i}`});return {actor,project};
  }));
  for(const [i,{actor,project}] of rows.entries()){
    const own=await f.service.projects(actor);assert.deepEqual(own.projects.map(row=>row.id),[project.id]);
    const foreign=rows[(i+1)%rows.length];
    await assert.rejects(()=>f.service.createTask(actor,foreign.project.id,{title:'Unauthorized cross-scope fixture'}));
  }
  assert.equal((await new LocalOperationsRepository(f.filename).workspaces()).length,40);
});

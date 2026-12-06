import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createGovernanceRouter } from '../governance';
import { LocalPrivateDraftRepository, createPrivateDraftRouter, validatePrivateDrafts } from './privateDrafts';
import { draftCollections, type PrivateDraftData } from '../../src/operations/privateDrafts';
const fixture = (): PrivateDraftData => Object.fromEntries(draftCollections.map(key => [key, []])) as PrivateDraftData;

test('private draft migration uses real HTTP, revisions, file recovery and user/workspace isolation', async t => {
  const dir = mkdtempSync(path.join(tmpdir(),'clicko-private-draft-test-'));
  const repo = new LocalPrivateDraftRepository(dir), app = express();
  app.use(express.json()); app.use('/governance', createGovernanceRouter({dataFile:null})); app.use('/drafts', createPrivateDraftRouter(repo));
  const server = app.listen(0,'127.0.0.1'); await new Promise<void>(resolve=>server.once('listening',resolve));
  t.after(async()=>{ await new Promise<void>(resolve=>server.close(()=>resolve())); rmSync(dir,{recursive:true}); });
  const url=`http://127.0.0.1:${(server.address() as {port:number}).port}/drafts`;
  const headers={'Content-Type':'application/json','x-workspace-id':'ws-1','x-user-id':'usr-master'};
  const data=fixture();
  data.clients.push({id:'controlled-client',workspaceId:'ws-1',name:'Declared fixture'} as any);
  assert.equal((await fetch(url,{headers})).status,200);
  const saved=await fetch(url,{method:'PUT',headers,body:JSON.stringify({expectedRevision:0,data})});
  assert.equal(saved.status,200); assert.equal((await saved.json()).document.revision,1);
  assert.equal((await fetch(url,{method:'PUT',headers,body:JSON.stringify({expectedRevision:0,data})})).status,409);
  assert.equal((await fetch(url,{method:'PUT',headers:{...headers,origin:'null'},body:JSON.stringify({expectedRevision:1,data})})).status,403);
  const owner={workspaceId:'ws-1',userId:'usr-master'};
  assert.equal((await new LocalPrivateDraftRepository(dir).read(owner)).current?.data.clients[0].name,'Declared fixture');
  assert.equal((await repo.read({...owner,userId:'different-user'})).current,null);
  assert.equal((await repo.read({...owner,workspaceId:'other-workspace'})).current,null);
  data.clients[0].name='Changed fixture'; await repo.change(owner,1,data);
  const versions=await new LocalPrivateDraftRepository(dir).read(owner);
  assert.equal(versions.current?.revision,2); assert.equal(versions.history[0].data.clients[0].name,'Declared fixture');
  const restored=await fetch(url+'/restore',{method:'POST',headers,body:JSON.stringify({expectedRevision:2,revision:1})});
  assert.equal(restored.status,200);const restoredBody=await restored.json();assert.equal(restoredBody.document.revision,3);assert.equal(restoredBody.document.data.clients[0].name,'Declared fixture');
  assert.equal((await repo.read(owner)).history[0].data.clients[0].name,'Changed fixture');
  assert.equal((await fetch(url+'/restore',{method:'POST',headers,body:JSON.stringify({expectedRevision:2,revision:1})})).status,409);
  assert.equal((await fetch(url,{headers:{...headers,'x-workspace-id':'foreign'}})).status,401);
});

test('drafts reject credentials, prototype keys, foreign attribution and oversized or malformed collections',()=>{
  assert.equal(validatePrivateDrafts(fixture(),'w'),true);
  assert.equal(validatePrivateDrafts({...fixture(),connectedAccounts:[]},'w'),false);
  for (const row of [{id:'x',workspaceId:'other'},{id:'x',accessToken:'never-store'},{id:'x',apiKey:'never-store'},{id:'x',api_key:'never-store'},{id:'x',refresh_token:'never-store'},{id:'x',copy:'x'.repeat(256001)}])
    assert.equal(validatePrivateDrafts({...fixture(),posts:[row]},'w'),false);
  assert.equal(validatePrivateDrafts({...fixture(),posts:[{id:'x'},{id:'x'}]},'w'),false);
  assert.equal(validatePrivateDrafts(JSON.parse('{"__proto__":{}}'),'w'),false);
});

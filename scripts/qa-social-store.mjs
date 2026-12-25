import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PostgresSocialIntegrationRepository} from '../server/integrations/postgresRepository.ts';
const dsn=process.env.SOCIAL_DATABASE_URL;
assert.equal(process.env.NODE_ENV,'test');
assert.equal(new URL(dsn).host,'127.0.0.1:56439');
const stateHash=randomUUID();
const open=()=>new PostgresSocialIntegrationRepository(dsn,false);
let repo=open();
try {
  await repo.addState({stateHash,provider:'youtube',ownerType:'workspace',ownerId:randomUUID(),
    browserBindingHash:randomUUID(),actorId:randomUUID(),returnTo:'/connected-accounts',
    redirectUri:'http://127.0.0.1/api/integrations/oauth/callback',
    createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString()});
  await repo.close();
  repo=open();
  assert.equal((await repo.findState(stateHash)).provider,'youtube');
  const results=await Promise.all([repo.consumeState(stateHash),repo.consumeState(stateHash)]);
  assert.equal(results.filter(Boolean).length,1);
  assert.ok(!await repo.findState(stateHash));
  console.log('PASS PostgreSQL: persisted OAuth state, single concurrent consumer');
} finally { await repo.close(); }

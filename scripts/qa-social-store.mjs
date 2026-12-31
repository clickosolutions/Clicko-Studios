import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PostgresSocialIntegrationRepository} from '../server/integrations/postgresRepository.ts';
import {createTokenCipher} from '../server/integrations/crypto.ts';
import {randomBytes} from 'node:crypto';
const dsn=process.env.SOCIAL_DATABASE_URL;
assert.equal(process.env.NODE_ENV,'test');
assert.equal(new URL(dsn).host,'127.0.0.1:56439');
assert.equal(new URL(dsn).username,'clicko_runtime');
process.env.NODE_ENV='production'; // use migrated schema with no runtime DDL in the isolated cluster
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
  const owner={ownerType:'workspace',ownerId:randomUUID()};
  const cipher=createTokenCipher(randomBytes(32).toString('base64'));
  const token=randomUUID();
  const connection={...owner,provider:'youtube',providerAccountId:randomUUID(),displayName:'QA',
    accessTokenEncrypted:cipher.encrypt(token),status:'connected',scopes:[],capabilities:{},providerMetadata:{}};
  await repo.upsert(connection);
  await repo.upsert(connection);
  await repo.close();
  repo=open();
  const rows=await repo.list(owner);
  assert.equal(rows.length,1);
  assert.ok(!JSON.stringify(rows).includes(token));
  assert.equal(cipher.decrypt(rows[0].accessTokenEncrypted),token);
  const pending={connectionId:rows[0].id,contentId:randomUUID(),scheduledAt:new Date().toISOString()};
  assert.equal(await repo.schedule({...owner,ownerId:randomUUID()},pending),undefined);
  const scheduled=await repo.schedule(owner,pending);
  assert.equal((await repo.schedule(owner,pending)).id,scheduled.id);
  const claims=await Promise.all([repo.claimDue(new Date().toISOString(),1),repo.claimDue(new Date().toISOString(),1)]);
  assert.equal(claims.flat().length,1);
  const reservation={connectionId:rows[0].id,idempotencyKey:scheduled.id,requestHash:randomUUID()};
  const reservations=await Promise.all(Array.from({length:20},()=>repo.claimPublication(owner,reservation)));
  assert.equal(reservations.filter(Boolean).length,1);
  const video=await repo.schedule(owner,{...pending,provider:'tiktok',contentId:randomUUID()});
  await repo.updateScheduled(owner,video.id,{status:'processing',providerPostId:'test-operation'});
  const before=new Date().toISOString(), stamp=new Date(Date.now()+60000).toISOString();
  const checks=await Promise.all([repo.claimProcessing(before,stamp),repo.claimProcessing(before,stamp)]);
  assert.deepEqual(checks.flat().map(row=>row.id),[video.id]);
  assert.deepEqual(await repo.claimProcessing(before,stamp),[]);
  console.log('PASS concurrent publication reservations and status leases');
  const size=1000;
  const start=performance.now();
  for(let i=0;i<size;i+=25) {
    await Promise.all(Array.from({length:25},()=>repo.schedule(owner,{...pending,contentId:randomUUID(),provider:'youtube'})));
  }
  const seen=new Set();
  const consumers=Array.from({length:8},async()=>{
    for (;;) {
      const batch=await repo.claimDue(new Date().toISOString(),10);
      if(!batch.length)break;
      for(const job of batch){
        assert.equal(job.ownerId,owner.ownerId);
        assert.equal(job.status,'publishing');
        assert.ok(!seen.has(job.id));
        seen.add(job.id);
      }
    }
  });
  await Promise.all(consumers);
  assert.equal(seen.size,size);
  console.log('PASS PostgreSQL isolated queue: 1000 jobs, 8 consumers, no duplicate claims, insert + claim ms',Math.round(performance.now()-start));
  console.log('PASS encrypted social connection, tenant, deduplication, scheduling and concurrent claim');
  console.log('PASS PostgreSQL: persisted OAuth state, single concurrent consumer');
} finally { await repo.close(); }

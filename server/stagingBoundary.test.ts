import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {requireSameOrigin} from './governance';
import {validateProductionEnvironment} from './production';

test('governance behind a proxy trusts only the configured public origin in production', async t=>{
  const previous={...process.env};
  t.after(()=>{process.env=previous;});
  process.env.NODE_ENV='production';
  process.env.PUBLIC_APP_URL='https://app.example.test';
  const app=express();
  app.post('/',requireSameOrigin,(_req,res)=>{res.sendStatus(204);});
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>{server.close();});
  await once(server,'listening');
  const address=server.address();
  assert.ok(address && typeof address!=='string');
  const url='http://127.0.0.1:'+address.port;
  for(const [origin,status] of [['https://app.example.test',204],[url,403],['http://app.example.test',403],['null',403]] as const){
    const r=await fetch(url,{method:'POST',headers:{origin}});
    assert.equal(r.status,status);
  }
});

test('persistent server rejects serverless, auth shortcuts and TLS overrides',t=>{
  const previous={...process.env};
  t.after(()=>{process.env=previous;});
  Object.assign(process.env,{NODE_ENV:'production',VERCEL:'1',AUTH_DEV_EXPOSE_TOKENS:'true',
    SOCIAL_DATABASE_URL:'postgresql://127.0.0.1/db?sslmode=disable'});
  assert.throws(validateProductionEnvironment,/PERSISTENT_BACKEND_REQUIRED.*DEV_AUTH_FORBIDDEN.*SOCIAL_DATABASE_TLS_OVERRIDE_FORBIDDEN/);
});

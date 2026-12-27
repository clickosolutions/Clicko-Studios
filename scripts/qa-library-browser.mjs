import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import express from 'express';
import {chromium} from '@playwright/test';
import {once} from 'node:events';

assert.equal(process.env.NODE_ENV,'test');
assert.match(process.argv[2],/^\d+$/);
Object.assign(process.env,{CLICKO_DEV_AUTH_BYPASS:'false',CLICKO_DEV_MODE:'false',AUTH_EMAIL_VERIFICATION_REQUIRED:'false',CLICKO_NODE_OUTBOUND_ENABLED:'false'});
const {createStudiosProxy}=await import('../server/studios/proxy.ts');
const {createGovernanceRouter}=await import('../server/governance.ts');
const app=express();
const library='/api/v1/studios/v1/library';
app.use('/api/governance',express.json(),createGovernanceRouter({dataFile:null}));
app.use('/api/v1/studios/v1',createStudiosProxy({origin:'http://127.0.0.1:'+process.argv[2],secret:process.env.CLICKO_STUDIOS_BRIDGE_SECRET}));
app.get('/',(_,res)=>res.send('<title>QA</title>'));
const browser=await chromium.launch({channel:'chrome'});
const server=app.listen(0,'127.0.0.1');
try{
  await once(server,'listening');
  const open=async()=>{
    const page=await browser.newPage();
    await page.goto('http://127.0.0.1:'+server.address().port);
    const password='Qa1'+randomUUID();
    const status=await page.evaluate(async payload=>(await fetch('/api/governance/auth/signup',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
    })).status,{email:randomUUID()+'@example.test',name:'Test Library',password,confirmation:password,termsAccepted:true,privacyAccepted:true});
    assert.equal(status,201);
    return page;
  };
  const fresh=await open();
  assert.equal(await fresh.evaluate(async path=>(await fetch(path,{headers:{'x-clicko-studio-module':'library'}})).status,library+'/uploads'),402);
  // Use the two active tenants already seeded by the isolated test router.
  const seeded=async(workspace,user)=>{
    const page=await browser.newPage({extraHTTPHeaders:{'x-workspace-id':workspace,'x-user-id':user}});
    await page.goto('http://127.0.0.1:'+server.address().port);
    return page;
  };
  const page=await seeded('ws-1','usr-master');
  const value=randomUUID();
  const result=await page.evaluate(async({library,value})=>{
    const body=new FormData();
    body.append('file',new File([value],'controle.txt',{type:'text/plain'}));
    const headers={'x-clicko-studio-module':'library'};
    const response=await fetch(library+'/uploads',{method:'POST',headers,body});
    if(!response.ok)return {status:response.status};
    const item=library+'/uploads/'+(await response.json()).id;
    const download=await fetch(item+'/content');
    return {item,status:response.status,read:download.status,bytes:Array.from(new Uint8Array(await download.arrayBuffer()))};
  },{library,value});
  assert.equal(result.status,201);
  assert.equal(result.read,200);
  const digest=data=>createHash('sha256').update(data).digest('hex');
  assert.equal(digest(Buffer.from(result.bytes)),digest(value));
  const other=await seeded('ws-personal','usr-master-personal');
  assert.equal(await other.evaluate(async path=>(await fetch(path)).status,result.item+'/content'),404);
  console.log('PASS Chrome → Express → FastAPI: upload, checksum, account isolation');
}finally{server.close();server.closeAllConnections();await browser.close();}

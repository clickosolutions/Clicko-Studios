// Browser cookie/HTTP journey, not a replacement for the full UI.
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import express from 'express';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

assert.equal(process.env.NODE_ENV,'test');
Object.assign(process.env,{CLICKO_DEV_AUTH_BYPASS:'false',CLICKO_DEV_MODE:'false',CLICKO_DEV_SUPER_ADMIN:'false',
  AUTH_EMAIL_VERIFICATION_REQUIRED:'false',RESEND_API_KEY:'',AUTH_MAIL_FROM:'',CLICKO_NODE_OUTBOUND_ENABLED:'false'});
const {createGovernanceRouter}=await import('../server/governance.ts');
const root=await mkdtemp(path.join(tmpdir(),'clicko-browser-qa-'));
const dataFile=path.join(root,'state.json');
const start=async(port=0)=>{
  const app=express();
  app.get('/',(_,res)=>res.send('<title>QA</title>'));
  app.use(express.json(),createGovernanceRouter({dataFile}));
  const s=app.listen(port,'127.0.0.1');
  await new Promise(resolve=>s.once('listening',resolve));
  return s;
};
const browser=await chromium.launch({channel:'chrome'});
let server=await start();
const address=server.address();
const origin='http://127.0.0.1:'+address.port;
const stop=()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
const call=async(page,url,body,expected=200)=>{
  const result=await page.evaluate(async({url,body})=>{
    const response=await fetch(url,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const data=await response.json().catch(()=>({}));
    return {status:response.status,revision:data.revision,home:data.value?.homePage,workspace:data.account?.workspaceId};
  },{url,body});
  assert.equal(result.status,expected,url+' status '+result.status);
  return result;
};
try{
  const account=await browser.newContext();
  const [one,two,other]=await Promise.all([account.newPage(),account.newPage(),browser.newPage()]);
  for(const page of [one,two,other])await page.goto(origin);
  const password='Qa1'+randomUUID();
  const email='test-person@example.test';
  const signup={name:'Pessoa Teste',email,password,confirmation:password,termsAccepted:true,privacyAccepted:true};
  await call(one,'/auth/signup',signup,201);
  const personal=(await call(two,'/auth/session')).workspace;
  assert.ok(personal);
  assert.ok((await account.cookies()).some(c=>c.httpOnly && c.sameSite==='Strict'));
  await call(other,'/auth/signup',{...signup,email:'test-other@example.test'},201);
  const device=await browser.newPage();
  await device.goto(origin);
  await call(device,'/auth/session',undefined,401);
  await call(device,'/auth/login',{email,password});
  const value={homePage:'library',autoWorkspace:'last',defaultView:'cards',calendarView:'month',contentSort:'recent',persistentFilters:true,openLastPage:false,restoreContext:true,aiLanguage:'pt-BR'};
  await call(one,'/auth/preferences',{revision:0,value});
  await call(two,'/auth/preferences',{revision:0,value},409);
  assert.equal((await call(device,'/auth/preferences')).home,'library');
  assert.equal((await call(other,'/auth/preferences')).revision,0);
  assert.equal((await call(device,'/auth/session')).workspace,personal);
  await call(one,'/workspaces/register',{name:'Empresa Teste',type:'company'},201);
  const workspaceId=(await call(two,'/auth/session')).workspace;
  assert.ok(workspaceId && workspaceId!==personal);
  await call(other,'/auth/session/workspace',{workspaceId},403);
  assert.equal((await call(device,'/auth/session')).workspace,personal);
  await call(device,'/auth/session/workspace',{workspaceId});
  await call(one,'/auth/session/workspace',{workspaceId:personal});
  await stop();
  server=await start(address.port);
  assert.equal((await call(two,'/auth/preferences')).revision,1);
  assert.equal((await call(device,'/auth/session')).workspace,workspaceId);
  assert.equal((await call(two,'/auth/session')).workspace,personal);
  await call(two,'/auth/logout',{},204);
  await call(one,'/auth/session',undefined,401);
  assert.equal((await call(device,'/auth/session')).workspace,workspaceId);
  await call(one,'/auth/login',{email,password});
  await call(device,'/auth/session/revoke-others',{},204);
  await call(two,'/auth/session',undefined,401);
  await call(device,'/auth/logout',{},204);
  // Only the isolated test router permits the seeded company identity.
  const invite=async(path,body,expected)=>{
    const response=await fetch(origin+path,{method:'POST',headers:{origin,'Content-Type':'application/json',
      'x-workspace-id':'ws-1','x-user-id':'usr-master'},body:JSON.stringify(body)});
    assert.equal(response.status,expected,path+' status '+response.status);
    return response.json();
  };
  const first=await invite('/invites',{name:signup.name,email,modules:['calendar'],reserveSeat:true},201);
  const next=await invite('/users/'+first.id+'/resend-invite',{},200);
  assert.ok(next.developmentInviteToken && next.developmentInviteToken!==first.developmentInviteToken);
  const accept='/invites/accept';
  const token=next.developmentInviteToken;
  await call(device,accept,{token:first.developmentInviteToken,password},404);
  await call(device,accept,{token,password:password+'x'},403);
  await call(device,accept,{token,password});
  await call(device,accept,{token,password},404);
  console.log('PASS Chrome: isolated accounts, independent workspace sessions, restart and logout');
}finally{await browser.close();await stop();}

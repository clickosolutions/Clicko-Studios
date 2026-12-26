import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {Pool} from 'pg';
import {execFileSync} from 'node:child_process';
import express from 'express';
import {initialIdentity,createGovernanceRouter,closeIdentity} from '../governance';
import {IdentityStore,identityConfig,migrateIdentity} from './identity';
import {processMail} from './authMail';

const url=process.env.CLICKO_QA_IDENTITY_PG;
test('identity PostgreSQL: migration, HTTP signup, encrypted outbox, commit, restart and conflict', {skip:!url}, async t=>{
  assert.ok(['localhost','127.0.0.1'].includes(new URL(url!).hostname));
  const schema='auth_test_'+randomUUID().replaceAll('-','');
  const config={...identityConfig(url!),options:'-c search_path='+schema};
  const pool=new Pool(config);
  await pool.query('CREATE SCHEMA '+schema);
  const previous={...process.env};
  t.after(async()=>{
    process.env=previous;
    await closeIdentity();
    await pool.query('DROP SCHEMA '+schema+' CASCADE');
    await pool.end();
  });
  const seed=initialIdentity();
  assert.equal(seed.users.length,0);
  const lock=await pool.connect();
  await lock.query('SELECT pg_advisory_lock(51082241)');
  try{await assert.rejects(migrateIdentity(pool,seed),/ALREADY_RUNNING/);}
  finally{await lock.query('SELECT pg_advisory_unlock(51082241)');lock.release();}
  await migrateIdentity(pool,seed);
  await assert.rejects(migrateIdentity(pool,seed),/ALREADY_INITIALIZED/);
  await pool.query('GRANT USAGE ON SCHEMA '+schema+' TO clicko_runtime');
  await pool.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA '+schema+' TO clicko_runtime');
  await pool.query('REVOKE INSERT,UPDATE,DELETE ON identity_migration FROM clicko_runtime');
  const runtime={...identityConfig(process.env.SOCIAL_DATABASE_URL!),options:config.options};
  Object.assign(process.env,{NODE_ENV:'production',AUTH_EMAIL_VERIFICATION_REQUIRED:'true',AUTH_MAIL_VALIDATED:'true',PUBLIC_APP_URL:'https://app.example.test',AUTH_MAIL_FROM:'test@example.test',RESEND_API_KEY:'fixture',AUTH_OUTBOX_KEY:randomBytes(32).toString('base64')});
  const app=express();
  app.use(express.json());
  app.use(createGovernanceRouter({postgres:runtime}));
  const server=app.listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server.once('listening',resolve));
  t.after(()=>{server.close();});
  const post=(path:string,data:unknown,cookie='')=>fetch('http://127.0.0.1:'+(server.address() as {port:number}).port+'/auth/'+path,{
    method:'POST',headers:{'Content-Type':'application/json',origin:'https://app.example.test',cookie},body:JSON.stringify(data)
  });
  const form={name:'Conta Teste',email:'test@example.test',password:'TesteSeguro123',confirmation:'TesteSeguro123',termsAccepted:true,privacyAccepted:true};
  const signup=await post('signup',form);
  assert.equal(signup.status,202);
  assert.equal((await signup.json()).developmentToken,undefined);
  assert.equal((await post('signup',form)).status,409);
  const jobs=await pool.query('SELECT * FROM identity_mail');
  assert.equal(jobs.rowCount,1);
  assert.ok(!jobs.rows[0].payload.includes(form.email));
  let token='';
  await processMail(pool,async()=>new Response(null,{status:429}));
  assert.equal((await pool.query('SELECT state FROM identity_mail')).rows[0].state,'queued');
  await pool.query('UPDATE identity_mail SET due=now()');
  await processMail(pool,async(_,opts)=>{
    assert.equal(new Headers(opts?.headers).get('Idempotency-Key'),jobs.rows[0].id);
    const link=JSON.parse(String(opts?.body)).text.split('\n\n')[1];
    token=new URLSearchParams(new URL(link).hash.slice(1)).get('token')!;
    return Response.json({id:'fixture'});
  });
  assert.equal((await pool.query('SELECT state FROM identity_mail')).rows[0].state,'accepted');
  await pool.query('UPDATE identity_mail SET due=now()');
  await processMail(pool,async()=>Response.json({last_event:'delivered'}));
  assert.equal((await pool.query('SELECT state FROM identity_mail')).rows[0].state,'delivered');
  const verified=await post('verify-email',{token});
  assert.equal(verified.status,200);
  assert.match(verified.headers.get('set-cookie')||'',/HttpOnly.*SameSite=Strict.*Secure/);
  assert.equal((await post('verify-email',{token})).status,400);
  const first=verified.headers.get('set-cookie')!.split(';')[0];
  const value={homePage:'library',autoWorkspace:'last',defaultView:'cards',calendarView:'month',contentSort:'recent',persistentFilters:true,openLastPage:false,restoreContext:true,aiLanguage:'pt-BR'};
  assert.equal((await post('preferences',{revision:0,value})).status,401);
  assert.equal((await post('preferences',{revision:0,value:{...value,role:'owner'}},first)).status,422);
  assert.equal((await post('preferences',{revision:0,value},first)).status,200);
  assert.equal((await post('preferences',{revision:0,value},first)).status,409);
  const device=await post('login',form);
  assert.equal(device.status,200);
  const deviceCookie=device.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await post('session/revoke-others',{},first)).status,204);
  assert.equal((await post('preferences',{revision:1,value},deviceCookie)).status,401);
  assert.equal((await post('forgot-password',{email:form.email})).status,202);
  assert.equal((await post('forgot-password',{email:form.email})).status,202);
  assert.equal((await pool.query("SELECT FROM identity_mail WHERE state='queued'")).rowCount,1);
  let reset='';
  await processMail(pool,async(_,opts)=>{
    reset=new URLSearchParams(new URL(JSON.parse(String(opts?.body)).text.split('\n\n')[1]).hash.slice(1)).get('token')!;
    return Response.json({id:'reset-fixture'});
  });
  const change={token:reset,password:'Substituta789',confirmation:'Substituta789'};
  assert.equal((await post('reset-password',change)).status,200);
  assert.equal((await post('reset-password',change)).status,400);
  assert.equal((await post('login',form)).status,401);
  form.password=change.password;
  const reader=new IdentityStore(runtime,(v):v is typeof seed=>!!v);
  t.after(async()=>{await reader.close();});
  const saved=reader.load();
  assert.deepEqual(saved.authCredentials[0].preferences,{revision:1,value});

  assert.equal(saved.authSessions.length,1);
  assert.equal(saved.authCredentials.length,1);
  assert.equal((await pool.query('SELECT FROM identity_session')).rowCount,1);
  await assert.rejects(pool.query("UPDATE identity_state SET document=jsonb_set(document,'{users}','[]')"),{code:'23503'});
  await pool.query('UPDATE identity_state SET revision=revision+1');
  const rejected=await post('login',form);
  assert.equal(rejected.status,503);
  assert.equal(rejected.headers.get('set-cookie'),null);
  assert.equal((await pool.query('SELECT FROM identity_session')).rowCount,1);
  if(process.env.CLICKO_QA_IDENTITY_BACKUP){
    const pg=new URL(url!);
    execFileSync('pg_dump',['-w','-Fc','-n',schema,'-f',process.env.CLICKO_QA_IDENTITY_BACKUP],{
      env:{...process.env,PGHOST:pg.hostname,PGUSER:pg.username,PGPASSWORD:pg.password,PGPORT:pg.port,PGDATABASE:pg.pathname.slice(1)}
    });
  }
});

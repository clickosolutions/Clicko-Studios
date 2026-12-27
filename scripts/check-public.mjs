import {readFileSync} from 'node:fs';
import {publicOrigin} from './public-origins.mjs';
const app=publicOrigin(process.env);
const routes=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8')).rewrites;
const checks=[['/',200,'text/html'],...routes.filter(r=>r.source!=='/plans').map(r=>[r.source,200,'text/html']),
  // Retain the previous candidate's probes even where main lacks a route.
  ...['/inbox','/projects','/radar','/accept-invite'].filter(p=>!routes.some(r=>r.source===p)).map(p=>[p,200,'text/html']),
  ['/api/operations/notifications',401,'application/json'],
  ...['health','ready'].map(p=>['/api/'+p,200,'application/json']),
  ...['governance/auth/session','integrations/connections','governance/workspace','klic/memory','v1/studios/v1/library/folders'].map(p=>['/api/'+p,401,'application/json']),
  ['/api/integrations/oauth/callback',400,'text/']];
let pass=0, bundle;
const failures={html:0,api:0,transport:0};
for(let i=0;i<checks.length;i+=i===0?1:3) {
  await Promise.all(checks.slice(i,i===0?1:i+3).map(async ([path,status,type])=>{
    try {
      const r=await fetch(new URL(path,app),{redirect:'manual',signal:AbortSignal.timeout(12000)});
      const mime=r.headers.get('content-type')||'';
      let ok=r.status===status && mime.startsWith(type);
      if(ok && type==='text/html'){
        const js=(await r.text()).match(/src="(\/assets\/index-[\w-]+\.js)"/)?.[1];
        if(path==='/')bundle=js;
        ok=!!js && js===bundle;
      } else if(ok && type==='application/json'){
        const data=await r.json();
        ok=!!data && typeof data==='object' && /no-store/i.test(r.headers.get('cache-control')||'');
        if(path==='/api/health')ok=ok && data.status==='ok';
        if(path==='/api/ready')ok=ok && data.status==='ready' && !data.development;
      }
      if(ok)pass++;
      else if(path.startsWith('/api/'))failures.api++;
      else failures.html++;
      console.log(ok?'OK':'FAIL',path,r.status,mime.split(';')[0]);
    } catch { failures.transport++;console.log('FAIL',path,'transport/response'); }
  }));
  if(i===0 && !bundle)console.warn('PUBLIC_BUNDLE_NOT_IDENTIFIED');
}
console.log('PROBE_FAILURES',failures);
console.log({bundle,pass,fail:checks.length-pass});
if(pass!==checks.length)process.exitCode=1;

import {mkdtempSync,readFileSync,writeFileSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

import { deploymentOrigins } from './public-origins.mjs';
const {api,app}=deploymentOrigins(process.env);
const trial = process.env.CLICKO_YOUTUBE_TRIAL === 'true';
if (trial && (app.origin !== 'https://clicko-studios-previa.vercel.app' || api.origin !== 'https://clicko-studios.onrender.com'))
  throw Error('INVALID_TRIAL_ORIGIN');
// Do not package a public proxy pointing to a static SPA or an unavailable API.
for(const [route,status] of [['health',200],[trial?'ready/youtube':'ready',200],['governance/auth/session',401],['integrations/connections',401],...(trial ? [['governance/billing/catalog',401]] : [['governance/billing/status',401]])]) {
  const response=await fetch(new URL('/api/'+route,api),{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{Origin:app.origin}});
  if(response.status!==status || !response.headers.get('content-type')?.includes('application/json') ||
     !/no-store/i.test(response.headers.get('cache-control')||''))
    throw Error('BACKEND_CHECK_FAILED: '+route+' '+response.status);
  const data=await response.json().catch(()=>null);
  if(!data || typeof data!=='object' || (route==='health' && data.status!=='ok') ||
     (route==='ready/youtube' && data.status!=='youtube_ready') ||
     (route==='ready' && (data.status!=='ready' || data.development)))
    throw Error('BACKEND_STATE_INVALID: '+route);
}
execFileSync(process.execPath,['scripts/verify-build.mjs']);
const config=JSON.parse(readFileSync('vercel.json','utf8'));
const html=readFileSync('dist/web/index.html','utf8');
config.headers[0].headers.push({key:'X-Clicko-Build',value:createHash('sha256').update(html).digest('hex')});
const inline=html.match(/<script data-clicko-theme-bootstrap>([\s\S]*?)<\/script>/)[1];
// HTML parsers normalize Windows CRLF and lone CR before CSP hashes the script.
const hash=createHash('sha256').update(inline.replace(/\r\n?/g,'\n')).digest('base64');
config.headers[0].headers.push({key:'Content-Security-Policy',value:
  "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'sha256-"+hash+"'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https:; media-src 'self' blob: https:; worker-src 'self' blob:"});
config.headers.push({source:'/api/:path*',headers:[{key:'Cache-Control',value:'private, no-store'}]});
if(trial) config.headers[0].headers.push({key:'X-Robots-Tag',value:'noindex, nofollow, noarchive'});
config.rewrites.unshift({source:'/api/:path*',destination:api.origin+'/api/:path*'});
Object.assign(config,{framework:null,outputDirectory:'web',buildCommand:null,installCommand:null});
const dir=mkdtempSync(path.join(tmpdir(),'clicko-web-'));
cpSync('dist/web',path.join(dir,'web'),{recursive:true,filter:source=>
  !['stitch','auth/README.md'].includes(path.relative('dist/web',source).split(path.sep).join('/'))});
writeFileSync(path.join(dir,'vercel.json'),JSON.stringify(config,null,2),{flag:'wx'});
if(process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT,'dir='+dir+'\n',{flag:'a'});
console.info(dir);

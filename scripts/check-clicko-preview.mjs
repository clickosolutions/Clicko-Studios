import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';

const expected = createHash('sha256').update(readFileSync('dist/web/index.html')).digest('hex');
const origin = 'https://clicko-studios-previa.vercel.app';
const paths = ['/', ...JSON.parse(readFileSync('vercel.json','utf8')).rewrites.map(r=>r.source)];
async function verify(path) {
  const response = await fetch(origin+path,{redirect:'error',signal:AbortSignal.timeout(12000)});
  assert.equal(response.status,200,path);
  assert.equal(response.headers.get('x-clicko-build'),expected,path);
  assert.match(response.headers.get('content-type') || '',/^text\/html/);
  const html = await response.text();
  assert.equal(createHash('sha256').update(html).digest('hex'),expected,path);
  if(path==='/'){
    const asset=html.match(/src="(\/assets\/index-[\w-]+\.js)"/)?.[1];
    assert(asset);
    const js=await fetch(origin+asset,{redirect:'error',signal:AbortSignal.timeout(20000)});
    assert.equal(js.status,200);
    assert.deepEqual(Buffer.from(await js.arrayBuffer()),readFileSync('dist/web'+asset));
  }
}
for(let attempt=1;;attempt++){
  try {await verify('/');break;}
  catch(error){if(attempt>=6)throw error;await wait(5000);}
}
for(let i=1;i<paths.length;i+=4)await Promise.all(paths.slice(i,i+4).map(verify));
for (const [route,status] of [['health',200],['governance/auth/session',401],['governance/billing/catalog',401]]) {
  const response=await fetch(origin+'/api/'+route,{redirect:'error',signal:AbortSignal.timeout(30000)});
  assert.equal(response.status,status,route);
  assert.match(response.headers.get('content-type') || '',/^application\/json/);
  assert.match(response.headers.get('cache-control') || '',/no-store/i);
}
console.log('Verified authenticated preview:',paths.length,'routes, API and JS bundle',expected);

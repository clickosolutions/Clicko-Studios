import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
const web=path.resolve('dist/web');
const html=readFileSync(path.join(web,'index.html'),'utf8');
const inline=html.match(/<script data-clicko-theme-bootstrap>([\s\S]*?)<\/script>/)?.[1];
assert.ok(inline,'BUILD_THEME_SCRIPT_MISSING');
const source=readFileSync(path.join(web,'theme-bootstrap.js'),'utf8').replace(/<\/script/gi,'<\\/script');
const hash=value=>createHash('sha256').update(value).digest('base64');
assert.equal(hash(inline),hash(source),'BUILD_CSP_THEME_HASH_MISMATCH');
for(const name of ['server.js','server.js.map','attachmentWorker.cjs','.env','.clicko-data','res2'])assert.equal(existsSync(path.join(web,name)),false,'BUILD_PRIVATE_FILE_IN_PUBLIC_OUTPUT');
function inspect(folder){for(const entry of readdirSync(folder,{withFileTypes:true})){
  const filename=path.join(folder,entry.name);
  assert.equal(entry.isSymbolicLink(),false,'BUILD_PUBLIC_SYMLINK_FORBIDDEN');
  if(entry.isDirectory())inspect(filename);
  else assert.equal(/\.(?:map|pem|key|sqlite|db)$/i.test(entry.name),false,'BUILD_PRIVATE_ARTIFACT_IN_PUBLIC_OUTPUT');
}}
inspect(web);
console.info('BUILD_PUBLIC_BOUNDARY_VERIFIED',{publicDirectory:'dist/web',backendOutsidePublic:existsSync(path.resolve('dist/server.js')),themeCspHashMatches:true});

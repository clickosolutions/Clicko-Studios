import test from 'node:test';
import assert from 'node:assert/strict';
import {deploymentOrigins,publicOrigin} from './public-origins.mjs';
import {readFileSync} from 'node:fs';
test('explicit production origin, separate proxy, no credentials or paths',()=>{
  assert.throws(()=>publicOrigin({NODE_ENV:'production'}));
  assert.throws(()=>publicOrigin({}), /PUBLIC_HTTPS_ORIGIN_REQUIRED/);
  const app=publicOrigin({PUBLIC_APP_URL:'https://app.example.test'}).origin;
  for(const api of [app, undefined,'https://localhost','https://127.0.0.1','http://api.example.test','https://u:p@api.example.test','https://api.example.test/path'])
    assert.throws(()=>deploymentOrigins({PUBLIC_APP_URL:app,CLICKO_API_ORIGIN:api}));
  assert.equal(deploymentOrigins({PUBLIC_APP_URL:'https://new.example.test',CLICKO_API_ORIGIN:'https://api.example.test'}).app.hostname,'new.example.test');
});
test('public navigation is explicit; API errors cannot fall through to HTML',()=>{
  const {rewrites}=JSON.parse(readFileSync('vercel.json','utf8'));
  const paths=new Set(rewrites.map(r=>r.source));
  assert.equal(paths.size,rewrites.length);
  for(const route of rewrites)assert.match(route.source,/^\/(?!api)[a-z/-]+$/);
  const navigation=readFileSync('src/App.tsx','utf8').split('const TAB_PATHS:')[1].split('const PATH_TABS')[0];
  for(const [,path] of navigation.matchAll(/: '(\/[a-z-]+)'/g))if(path!=='/subscription')assert.ok(paths.has(path),path);
});

import express from 'express';
import {readFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import assert from 'node:assert/strict';
assert.equal(process.env.NODE_ENV,'test');
Object.assign(process.env,{CLICKO_DEV_MODE:'false',CLICKO_DEV_AUTH_BYPASS:'false',CLICKO_DEV_SUPER_ADMIN:'false',CLICKO_NODE_OUTBOUND_ENABLED:'false',RESEND_API_KEY:'',AUTH_MAIL_FROM:''});
const {createGovernanceRouter}=await import('../server/governance.ts');
const app=express();
const dataFile=path.join(mkdtempSync(path.join(tmpdir(),'clicko-layout-')),'state.json');
app.use('/api/governance',express.json(),createGovernanceRouter({dataFile}));
app.use(express.static('dist/web'));
for (const {source,destination} of JSON.parse(readFileSync('vercel.json','utf8')).rewrites) {
  assert.equal(destination,'/index.html');
  app.get(source,(_,res)=>res.sendFile(path.resolve('dist/web/index.html')));
}
const server=app.listen(0,'127.0.0.1');
await once(server,'listening');
process.env.CLICKO_LAYOUT_PORT=String(server.address().port);
try { await import('./qa-public-layout.mjs'); }
finally { server.close(); server.closeAllConnections(); }

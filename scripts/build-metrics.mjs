import {readFileSync,readdirSync,statSync} from 'node:fs';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
const root=path.resolve('dist/web'),html=readFileSync(path.join(root,'index.html'),'utf8');
const initial=[...html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+\.(?:js|css))"/g)].map(match=>match[1]);
const metric=url=>{const bytes=readFileSync(path.join(root,url.replace(/^\//,'')));return {asset:url,bytes:bytes.length,gzipBytes:gzipSync(bytes).length};};
const assets=readdirSync(path.join(root,'assets')).filter(name=>/\.(js|css)$/.test(name)).map(name=>({asset:name,bytes:statSync(path.join(root,'assets',name)).size}));
console.log(JSON.stringify({kind:'production-build-assets-only-not-navigation-latency',initial:[...new Set(initial)].map(metric),
  totalJsBytes:assets.filter(row=>row.asset.endsWith('.js')).reduce((sum,row)=>sum+row.bytes,0),
  totalCssBytes:assets.filter(row=>row.asset.endsWith('.css')).reduce((sum,row)=>sum+row.bytes,0),
  jsChunks:assets.filter(row=>row.asset.endsWith('.js')).length},null,2));

import './verify-build.mjs';
import {cpSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

// Static design preview only. The authenticated app has a separate staging script.
const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
assert(config.rewrites.every(r => r.destination === '/index.html' && !r.source.startsWith('/api')));
const stage = mkdtempSync(join(tmpdir(), 'clicko-preview-'));
cpSync('dist/web', join(stage, 'web'), {
  recursive: true, filter: file => !['stitch', 'README.md'].includes(basename(file))
});
const html = readFileSync(join(stage, 'web/index.html'));
const digest = createHash('sha256').update(html).digest('hex');
config.headers[0].headers.push(
  {key:'X-Robots-Tag', value:'noindex, nofollow, noarchive'},
  {key:'Content-Security-Policy', value:"base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'none'"},
  {key:'X-Clicko-Build', value:digest}
);
writeFileSync(join(stage,'vercel.json'), JSON.stringify({
  headers:config.headers, rewrites:config.rewrites, framework:null,
  outputDirectory:'web', buildCommand:null, installCommand:null
}), {flag:'wx'});
if (process.env.GITHUB_OUTPUT) {
  writeFileSync(process.env.GITHUB_OUTPUT, 'dir='+stage+'\ndigest='+digest+'\n', {flag:'a'});
}
console.log(stage);

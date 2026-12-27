import {readFileSync} from 'node:fs';
import {isIP} from 'node:net';
const defaults=JSON.parse(readFileSync(new URL('../deploy/homologacao.json',import.meta.url),'utf8'));
function origin(value) {
  let url;
  try { url=new URL(value); } catch { throw Error('PUBLIC_HTTPS_ORIGIN_REQUIRED'); }
  if(url.protocol!=='https:' || url.username || url.password || url.href!==url.origin+'/' ||
     isIP(url.hostname) || !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname) ||
     /\.(?:local|localhost|internal)$/i.test(url.hostname)) throw Error('PUBLIC_HTTPS_ORIGIN_REQUIRED');
  return url;
}
export function publicOrigin(env) {
  return origin(env.PUBLIC_APP_URL || (env.NODE_ENV!=='production' ? defaults.publicOrigin : undefined));
}
export function deploymentOrigins(env) {
  const app=publicOrigin(env), api=origin(env.CLICKO_API_ORIGIN);
  if(app.hostname===api.hostname) throw Error('BACKEND_PROXY_LOOP');
  return {app,api};
}

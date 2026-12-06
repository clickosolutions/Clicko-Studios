import type { Pool } from 'pg';

export function monitorPostgresPool(pool:Pool,component:'social'|'operations'|'radar'|'private-drafts'|'rate-limit') {
  pool.on('error',()=>console.warn('CLICKO_DATABASE_CONNECTION_FAILURE',{component,code:'IDLE_CONNECTION_LOST'}));
}

/** pg connection-string SSL options override Pool.ssl. Strip them when verified TLS is mandatory. */
export function postgresTransport(connectionString:string, verifiedTls:boolean) {
  const url=new URL(connectionString);
  if(!['postgres:','postgresql:'].includes(url.protocol))throw new Error('POSTGRES_URL_REQUIRED');
  if(verifiedTls){
    for(const key of [...url.searchParams.keys()])if(/^(?:sslmode|sslcert|sslkey|sslrootcert|ssl|uselibpqcompat)$/i.test(key))url.searchParams.delete(key);
    return {connectionString:url.toString(),ssl:{rejectUnauthorized:true as const}};
  }
  return {connectionString,ssl:undefined};
}

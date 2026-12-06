/** Plan by default. Applying requires an explicit --apply against an authorized database. */
import 'dotenv/config';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
const version='001_security_persistence';
const sql=await readFile(new URL('../server/security/migrations/'+version+'.sql',import.meta.url),'utf8');
const checksum=createHash('sha256').update(sql).digest('hex');
if(!process.argv.includes('--apply')){
  console.info('SECURITY_MIGRATION_PLAN',{version,checksum,additive:true,applied:false});
}else{
  let pool,client;
  try{
    const source=process.env.CLICKO_OPERATIONS_DATABASE_URL || process.env.SOCIAL_DATABASE_URL;
    if(!source)throw new Error('DATABASE_REQUIRED');
    const url=new URL(source);if(!['postgres:','postgresql:'].includes(url.protocol))throw new Error('DATABASE_REQUIRED');
    for(const key of [...url.searchParams.keys()])if(/^(?:sslmode|sslcert|sslkey|sslrootcert|ssl|uselibpqcompat)$/i.test(key))url.searchParams.delete(key);
    pool=new pg.Pool({connectionString:url.toString(),ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000,statement_timeout:30000});
    client=await pool.connect();await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('clicko_security_migrations'))");
    await client.query('CREATE TABLE IF NOT EXISTS clicko_security_migrations(version text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
    const previous=(await client.query('SELECT checksum FROM clicko_security_migrations WHERE version=$1',[version])).rows[0];
    if(previous && previous.checksum!==checksum)throw new Error('MIGRATION_CHECKSUM_MISMATCH');
    if(!previous){await client.query(sql);await client.query('INSERT INTO clicko_security_migrations(version,checksum) VALUES($1,$2)',[version,checksum]);}
    await client.query('COMMIT');console.info('SECURITY_MIGRATION_COMPLETE',{version,alreadyApplied:Boolean(previous)});
  }catch(error){await client?.query('ROLLBACK').catch(()=>undefined);console.error('SECURITY_MIGRATION_FAILED',{code:error.message==='MIGRATION_CHECKSUM_MISMATCH'?'MIGRATION_CHECKSUM_MISMATCH':'DATABASE_VALIDATION_FAILED'});process.exitCode=1;}
  finally{client?.release();await pool?.end();}
}

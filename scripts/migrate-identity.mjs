import {Pool} from 'pg';
import {identityConfig,migrateIdentity} from '../server/security/identity.ts';
import {initialIdentity} from '../server/governance.ts';

if(process.argv[2]!=='--initialize-empty' || process.env.NODE_ENV!=='production'){
  console.info('No changes: empty PostgreSQL initialization requires --initialize-empty and NODE_ENV=production.');
}else{
  const pool=new Pool({...identityConfig(process.env.AUTH_MIGRATION_DATABASE_URL || ''),max:1,connectionTimeoutMillis:5000});
  try{
    await migrateIdentity(pool,initialIdentity());
    console.info('EMPTY_IDENTITY_INITIALIZED');
  }catch{
    console.error('IDENTITY_INITIALIZATION_REFUSED');
    process.exitCode=1;
  }finally{await pool.end();}
}

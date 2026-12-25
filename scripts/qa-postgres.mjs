import {mkdtempSync,writeFileSync,unlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const dir=mkdtempSync(join(tmpdir(),'clicko-qa-'));
const db=join(dir,'data'), file=join(dir,'bootstrap');
const run=(cmd,args)=>execFileSync(cmd,args,{stdio:'inherit'});
const password=randomBytes(32).toString('hex');
writeFileSync(file,password,{mode:0o600,flag:'wx'});
try {run('initdb',['-D',db,'-U','qa','--auth=scram-sha-256','--pwfile='+file,'-E','UTF8','--locale=C']);}
finally {unlinkSync(file);}
run('pg_ctl',['-D',db,'-l',join(dir,'qa.log'),'-o','-h 127.0.0.1 -p 56439','-w','start']);
try {
  process.env.SOCIAL_DATABASE_URL='postgresql://qa:'+password+'@127.0.0.1:56439/postgres';
  process.env.SOCIAL_DATABASE_SSL='disable';
  process.env.NODE_ENV='test';
  process.env.DOTENV_CONFIG_PATH=join(dir,'no-env');
  run(process.execPath,['scripts/migrate-social.mjs']);
  run(process.execPath,['scripts/migrate-social.mjs']);
  run(process.execPath,['--import','tsx','scripts/qa-social-store.mjs']);
  const env={...process.env,PGHOST:'127.0.0.1',PGPORT:'56439',PGUSER:'qa',PGPASSWORD:password,PGDATABASE:'postgres'};
  const pg=(bin,args)=>execFileSync(bin,args,{env,encoding:'utf8',windowsHide:true});
  const backup=join(dir,'social.dump');
  pg('pg_dump',['-w','-Fc','-f',backup]);
  pg('createdb',['-w','qa_restore']);
  pg('pg_restore',['-w','--single-transaction','--no-owner','-d','qa_restore',backup]);
  const result=pg('psql',['-X','-w','-At','-d','qa_restore','-c',
    "SELECT count(*) FROM clicko_schema_migrations WHERE version LIKE '00%_social_%'"]);
  if(result.trim()!=='4') throw Error('RESTORE_MIGRATION_MISSING');
  console.info('PASS isolated restore, social migration marker found');
} finally {
  run('pg_ctl',['-D',db,'-m','fast','-w','stop']);
  // Only the newly created isolated cluster, once shutdown has succeeded.
  if(dir.startsWith(join(tmpdir(),'clicko-qa-')))rmSync(dir,{recursive:true,maxRetries:3});
}

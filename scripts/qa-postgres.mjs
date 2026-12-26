import {mkdtempSync,writeFileSync,unlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {Client} from 'pg';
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
  const runtimePassword=randomBytes(32).toString('hex');
  const admin=new Client({connectionString:process.env.SOCIAL_DATABASE_URL});
  await admin.connect();
  try{
    await admin.query("CREATE ROLE clicko_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '"+runtimePassword+"'");
    await admin.query('GRANT USAGE ON SCHEMA public TO clicko_runtime');
    await admin.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO clicko_runtime');
    await admin.query('REVOKE INSERT,UPDATE,DELETE ON clicko_schema_migrations FROM clicko_runtime');
  }finally{await admin.end();}
  process.env.CLICKO_QA_IDENTITY_PG=process.env.SOCIAL_DATABASE_URL;
  process.env.CLICKO_QA_IDENTITY_BACKUP=join(dir,'identity.dump');
  process.env.SOCIAL_DATABASE_URL='postgresql://clicko_runtime:'+runtimePassword+'@127.0.0.1:56439/postgres';
  run(process.execPath,['--import','tsx','--test','server/security/identity.postgres.ts']);
  run(process.execPath,['--import','tsx','scripts/qa-social-store.mjs']);
  const env={...process.env,PGHOST:'127.0.0.1',PGPORT:'56439',PGUSER:'qa',PGPASSWORD:password,PGDATABASE:'postgres'};
  const pg=(bin,args)=>execFileSync(bin,args,{env,encoding:'utf8',windowsHide:true});
  function verifyMediaMigrations(){
    if(pg('psql',['-X','-w','-At','-c',"SELECT count(*) FROM pg_available_extensions WHERE name='vector'"]).trim()!=='1')
      throw Error('MEDIA_MIGRATIONS_REQUIRE_PGVECTOR');
    for(const [database,revision] of [['qa_library','0029_studio_library_parents'],['qa_delivery','0029_timeline_delivery_lookup']]){
      pg('createdb',['-w',database]);
      const url='postgresql+psycopg://qa@127.0.0.1:56439/'+database;
      const program=[
        'from app.config import get_settings',
        'from os import environ',
        'assert get_settings().database_url == environ["QA_EXPECTED_URL"]',
        'from alembic.config import Config',
        'from alembic import command',
        'cfg=Config("alembic.ini")',
        'command.upgrade(cfg,"'+revision+'")',
        'command.upgrade(cfg,"head")',
        'command.upgrade(cfg,"head")'
      ].join('\n');
      execFileSync(process.env.CLICKO_QA_PYTHON,['-B','-c',program],{
        cwd:join(process.cwd(),'backend'),windowsHide:true,stdio:'inherit',
        env:{...env,DATABASE_URL:url,QA_EXPECTED_URL:url}
      });
      const head=pg('psql',['-X','-w','-At','-d',database,'-c','SELECT version_num FROM alembic_version']).trim();
      if(head!=='0030_merge_library_delivery')throw Error('CATALOG_HEAD_MISMATCH');
      console.info('PASS Alembic',revision,'->',head);
    }
  }
  pg('createdb',['-w','qa_identity_restore']);
  pg('pg_restore',['-w','--single-transaction','--no-owner','-d','qa_identity_restore',process.env.CLICKO_QA_IDENTITY_BACKUP]);
  const query=sql=>pg('psql',['-X','-w','-At','-d','qa_identity_restore','-c',sql]).trim();
  const schema=query("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'auth_test_%'");
  if(!/^auth_test_[0-9a-f]{32}$/.test(schema))throw Error('IDENTITY_RESTORE_SCHEMA');
  if(query('SELECT count(*) FROM '+schema+'.identity_account')!=='1' ||
     query('SELECT count(*) FROM '+schema+'.identity_session')!=='1' ||
     query("SELECT document#>>'{authCredentials,0,preferences,revision}' FROM "+schema+".identity_state")!=='1')
    throw Error('IDENTITY_RESTORE_INCOMPLETE');
  console.info('PASS identity restore: account, session and preference revision');
  const backup=join(dir,'social.dump');
  pg('pg_dump',['-w','-Fc','-f',backup]);
  pg('createdb',['-w','qa_restore']);
  pg('pg_restore',['-w','--single-transaction','--no-owner','-d','qa_restore',backup]);
  const result=pg('psql',['-X','-w','-At','-d','qa_restore','-c',
    "SELECT count(*) FROM clicko_schema_migrations WHERE version LIKE '00%_social_%' OR version='005_radar'"]);
  if(result.trim()!=='5') throw Error('RESTORE_MIGRATION_MISSING');
  if(pg('psql',['-X','-w','-At','-d','qa_restore','-c','SELECT count(*) FROM clicko_social_connections']).trim()!=='1')
    throw Error('RESTORE_CONNECTION_MISSING');
  console.info('PASS isolated restore, social migration marker found');
  if(process.env.CLICKO_QA_PYTHON)verifyMediaMigrations();
} finally {
  run('pg_ctl',['-D',db,'-m','fast','-w','stop']);
  // Only the newly created isolated cluster, once shutdown has succeeded.
  if(dir.startsWith(join(tmpdir(),'clicko-qa-')))rmSync(dir,{recursive:true,maxRetries:3});
}

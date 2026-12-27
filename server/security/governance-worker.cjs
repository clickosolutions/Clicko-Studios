const {workerData:{port, signal, config}}=require('node:worker_threads');
const {Pool}=require('pg');
const pool=new Pool({...config,max:1,connectionTimeoutMillis:3000,statement_timeout:8000,lock_timeout:2000});
pool.on('error',()=>console.warn('IDENTITY_CONNECTION_LOST'));
port.on('message',async ({revision,document,mail})=>{
  let client;
  try {
    client=await pool.connect();
    if(!document){
      const {rows}=await client.query('SELECT revision,document FROM identity_state WHERE singleton AND (SELECT max(version) FROM identity_migration)=1');
      if(!rows.length) throw Error();
      port.postMessage(rows[0]);
    } else {
      await client.query('BEGIN');
      const result=await client.query('UPDATE identity_state SET document=$1, revision=revision+1 WHERE singleton AND revision=$2 RETURNING revision',[document,revision]);
      if(!result.rowCount)throw Error();
      if(mail)await client.query('INSERT INTO identity_mail(id,digest,payload) VALUES($1,$2,$3)',[mail.id,mail.digest,mail.payload]);
      await client.query('COMMIT');
      port.postMessage(result.rows[0]);
    }
  } catch {
    if(client)await client.query('ROLLBACK').catch(()=>{});
    port.postMessage(null);
  } finally {
    client?.release();
    Atomics.store(signal,0,1);
    Atomics.notify(signal,0);
  }
});

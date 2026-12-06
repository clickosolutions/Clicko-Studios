import test from 'node:test';
import assert from 'node:assert/strict';
import {Client,Pool} from 'pg';
import {postgresTransport,monitorPostgresPool} from './postgres';
test('actual pg parser cannot override verified production TLS through connection-string options',()=>{
  for(const suffix of ['sslmode=disable','sslmode=no-verify','sslmode=require&uselibpqcompat=true','ssl=false']){
    const config=postgresTransport('postgresql://fixture:fixture@db.invalid/fixture?'+suffix,true);
    const client=new Client(config);
    assert.deepEqual((client as any).connectionParameters.ssl,{rejectUnauthorized:true});
    assert.equal(config.connectionString.includes('sslmode'),false);
  }
  assert.equal(postgresTransport('postgresql://db.invalid/fixture',false).ssl,undefined);
  assert.throws(()=>postgresTransport('http://db.invalid/fixture',true),/POSTGRES_URL_REQUIRED/);
});
test('idle pool errors do not terminate the process or expose private connection diagnostics',async()=>{
  const pool=new Pool({max:1}),warn=console.warn;let logged='';
  try{console.warn=(...values)=>{logged+=JSON.stringify(values);};monitorPostgresPool(pool,'operations');assert.doesNotThrow(()=>pool.emit('error',new Error('PRIVATE_CONNECTION_SENTINEL')));assert.match(logged,/IDLE_CONNECTION_LOST/);assert.doesNotMatch(logged,/PRIVATE_CONNECTION_SENTINEL/);}
  finally{console.warn=warn;await pool.end();}
});

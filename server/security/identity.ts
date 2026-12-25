import {Pool, type PoolConfig} from 'pg';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {MessageChannel, Worker, receiveMessageOnPort} from 'node:worker_threads';

export function identityConfig(connectionString:string):PoolConfig {
  let url:URL;
  try{url=new URL(connectionString);}catch{throw Error('IDENTITY_DSN_REQUIRED');}
  if(!['postgres:','postgresql:'].includes(url.protocol)||url.search||url.hash) throw Error('IDENTITY_DSN_INVALID');
  const local=process.env.NODE_ENV!=='production' && ['localhost','127.0.0.1'].includes(url.hostname);
  return {connectionString,ssl:local?false:{rejectUnauthorized:true}};
}

// Run explicitly on a private database. Never initialize over an existing tenant.
export async function migrateIdentity(pool:Pool, initial:unknown){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    if(!(await client.query('SELECT pg_try_advisory_xact_lock(51082241) AS locked')).rows[0].locked)
      throw Error('IDENTITY_SERVER_ALREADY_RUNNING');
    await client.query('CREATE TABLE IF NOT EXISTS identity_migration(version integer PRIMARY KEY, applied timestamptz DEFAULT now())');
    if(!(await client.query('SELECT FROM identity_migration WHERE version=1')).rowCount){
      await client.query(readFileSync(path.resolve('server/security/governance.v1.sql'),'utf8'));
      await client.query('INSERT INTO identity_migration(version) VALUES(1)');
    }
    if((await client.query('SELECT FROM identity_state')).rowCount)throw Error('IDENTITY_ALREADY_INITIALIZED');
    await client.query('INSERT INTO identity_state(singleton,document) VALUES(true,$1)',[JSON.stringify(initial)]);
    await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}
  finally{client.release();}
}

export type Envelope={id:string;digest:string;payload:string};
// Existing usage receipts and billing callbacks require synchronous durability.
// Bound the bridge wait and refuse further writes after ambiguous outcomes.
export class IdentityStore<T>{
  private channel=new MessageChannel();
  private signal=new Int32Array(new SharedArrayBuffer(4));
  private worker:Worker;
  private revision?:string;
  private previous='';
  private failed=false;
  constructor(config:PoolConfig,private validate:(v:unknown)=>v is T){
    const port=this.channel.port2;
    this.worker=new Worker(path.resolve('server/security/governance-worker.cjs'),{
      workerData:{port,config,signal:this.signal},transferList:[port],execArgv:[]
    });
    this.worker.on('error',()=>{this.failed=true;});
    this.worker.unref();
  }
  private rpc(document?:string,mail?:Envelope){
    if(this.failed)throw Error('IDENTITY_RESTART_REQUIRED');
    Atomics.store(this.signal,0,0);
    this.channel.port1.postMessage({document,revision:this.revision,mail});
    const timeout=Atomics.wait(this.signal,0,0,15000)==='timed-out';
    const result=!timeout && receiveMessageOnPort(this.channel.port1)?.message;
    if(!result){this.failed=true;throw Error('IDENTITY_TRANSACTION_FAILED');}
    this.revision=result.revision;
    return result.document;
  }
  load(){
    const data:unknown=this.rpc();
    if(!this.validate(data))throw Error('IDENTITY_INVALID_SNAPSHOT');
    this.previous=JSON.stringify(data);
    return data;
  }
  save(data:T,mail?:Envelope){
    if(!this.validate(data))throw Error('IDENTITY_INVALID_SNAPSHOT');
    const encoded=JSON.stringify(data);
    if(encoded===this.previous&&!mail&&!this.failed)return;
    this.rpc(encoded,mail);
    this.previous=encoded;
  }
  healthy(){return !this.failed;}
  close(){this.channel.port1.close();return this.worker.terminate();}
}

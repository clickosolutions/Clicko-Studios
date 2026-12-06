import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import path from 'node:path';

/** Transitional single-host guard for the synchronous governance/KLIC stores.
 * Stale locks are deliberately not reclaimed automatically across hosts/PID reuse. */
export function acquireInstanceLease(root: string) {
  const directory=path.resolve(root);
  mkdirSync(directory,{recursive:true,mode:0o700});
  if(realpathSync(directory)!==directory)throw new Error('PERSISTENT_VOLUME_SYMLINK_FORBIDDEN');
  const filename=path.join(directory,'.clicko-instance.lock'),token=randomUUID();
  let fd:number;
  try { fd=openSync(filename,'wx',0o600); }
  catch { throw new Error('GOVERNANCE_INSTANCE_LOCKED_OPERATOR_REVIEW_REQUIRED'); }
  try { writeFileSync(fd,JSON.stringify({version:1,pid:process.pid,host:hostname(),startedAt:new Date().toISOString(),token}));fsyncSync(fd); }
  finally { closeSync(fd); }
  let released=false;
  return ()=>{
    if(released)return;released=true;
    try { if(existsSync(filename) && JSON.parse(readFileSync(filename,'utf8')).token===token)unlinkSync(filename); }
    catch { console.warn('CLICKO_INSTANCE_LOCK_REQUIRES_OPERATOR_REVIEW'); }
  };
}

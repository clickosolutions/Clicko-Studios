/** Offline, encrypted file-store backup. No deletion, no cloud calls, no in-place restore. */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readSync, closeSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip, createGunzip } from 'node:zlib';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const magic = Buffer.from('CLKOBK01');
const inside = (root, target) => { const rel = path.relative(root,target); return !rel || !rel.startsWith('..'+path.sep) && rel !== '..' && !path.isAbsolute(rel); };
function safeRoot(value) {
  if(typeof value !== 'string' || !value.trim()) throw new Error('BACKUP_PATH_REQUIRED');
  const resolved = path.resolve(value);
  if ([path.parse(resolved).root, os.homedir(), process.cwd(), os.tmpdir()].map(p=>path.resolve(p)).includes(resolved)) throw new Error('BACKUP_NARROW_PRIVATE_PATH_REQUIRED');
  for (const publicRoot of ['public','dist']) if (inside(path.resolve(publicRoot),resolved)) throw new Error('BACKUP_PUBLIC_PATH_FORBIDDEN');
  return resolved;
}
function noLinkedAncestors(value) {
  let cursor=path.resolve(value);
  while(!existsSync(cursor)) { const parent=path.dirname(cursor);if(parent===cursor)throw new Error('BACKUP_PATH_INVALID');cursor=parent; }
  if(realpathSync(cursor)!==cursor) throw new Error('BACKUP_SYMLINK_FORBIDDEN');
}
export function backupKey(encoded) {
  if (typeof encoded !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(encoded)) throw new Error('BACKUP_KEY_REQUIRED');
  const key = Buffer.from(encoded,'base64url'); if (key.length !== 32) throw new Error('BACKUP_KEY_REQUIRED'); return key;
}
function listFiles(root) {
  const rows=[];
  function visit(folder) {
    for(const name of readdirSync(folder).sort()) {
      const filename=path.join(folder,name), stat=lstatSync(filename);
      if(stat.isSymbolicLink()) throw new Error('BACKUP_SYMLINK_FORBIDDEN');
      if(name.endsWith('.lock') || name.endsWith('.tmp')) throw new Error('BACKUP_REQUIRES_QUIESCED_WRITERS');
      if(stat.isDirectory()) visit(filename);
      else if(stat.isFile()) rows.push({filename,relative:path.relative(root,filename).split(path.sep).join('/'),size:stat.size,mtime:stat.mtimeMs});
      else throw new Error('BACKUP_REGULAR_FILES_REQUIRED');
      if(rows.length>20000) throw new Error('BACKUP_FILE_LIMIT');
    }
  }
  visit(root); return rows;
}
function envelope(data,key) {
  const nonce=randomBytes(12), header=Buffer.concat([magic,nonce]), cipher=createCipheriv('aes-256-gcm',key,nonce);
  cipher.setAAD(header); return Buffer.concat([header,cipher.update(data),cipher.final(),cipher.getAuthTag()]);
}
function openEnvelope(data,key) {
  if(data.length<36 || !data.subarray(0,8).equals(magic)) throw new Error('BACKUP_FORMAT_INVALID');
  const decipher=createDecipheriv('aes-256-gcm',key,data.subarray(8,20));
  decipher.setAAD(data.subarray(0,20)); decipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([decipher.update(data.subarray(20,-16)),decipher.final()]);
}
export async function createBackup({source,destination,key,maintenance=false}) {
  if(!maintenance) throw new Error('BACKUP_MAINTENANCE_CONFIRMATION_REQUIRED');
  const root=safeRoot(source), parent=safeRoot(destination);
  noLinkedAncestors(root);noLinkedAncestors(parent);
  if(!lstatSync(root).isDirectory() || realpathSync(root)!==root) throw new Error('BACKUP_PRIVATE_DIRECTORY_REQUIRED');
  if(inside(root,parent)) throw new Error('BACKUP_DESTINATION_MUST_BE_SEPARATE');
  const files=listFiles(root);
  if(files.reduce((total,file)=>total+file.size,0)>100*1024**3) throw new Error('BACKUP_SIZE_LIMIT');
  mkdirSync(parent,{recursive:true,mode:0o700});
  const output=mkdtempSync(path.join(parent,'clicko-backup-'));
  const records=[];
  for(const [index,file] of files.entries()) {
    const name=String(index).padStart(6,'0')+'.enc', target=path.join(output,name), nonce=randomBytes(12), header=Buffer.concat([magic,nonce]);
    const cipher=createCipheriv('aes-256-gcm',key,nonce), hash=createHash('sha256'); cipher.setAAD(header);
    const stream=createWriteStream(target,{flags:'wx',mode:0o600}); stream.write(header);
    await pipeline(createReadStream(file.filename),new Transform({transform(chunk,_encoding,callback){hash.update(chunk);callback(null,chunk);}}),createGzip(),cipher,stream);
    appendFileSync(target,cipher.getAuthTag());
    const after=lstatSync(file.filename);
    if(after.size!==file.size || after.mtimeMs!==file.mtime) throw new Error('BACKUP_SOURCE_CHANGED');
    records.push({file:name,path:file.relative,size:file.size,sha256:hash.digest('hex')});
  }
  if(JSON.stringify(files)!==JSON.stringify(listFiles(root))) throw new Error('BACKUP_SOURCE_CHANGED');
  const manifest={version:1,createdAt:new Date().toISOString(),consistency:'offline-maintenance',files:records};
  writeFileSync(path.join(output,'manifest.enc'),envelope(Buffer.from(JSON.stringify(manifest)),key),{flag:'wx',mode:0o600});
  return {directory:output,files:records.length,bytes:records.reduce((n,f)=>n+f.size,0)};
}
export async function restoreBackup({backup,target,key}) {
  const source=safeRoot(backup), destination=safeRoot(target);
  const verificationFile=destination+'.restore-verified.json';
  noLinkedAncestors(source);noLinkedAncestors(destination);
  if(existsSync(destination) || existsSync(verificationFile)) throw new Error('RESTORE_NEW_DIRECTORY_REQUIRED');
  const manifestFile=path.join(source,'manifest.enc');
  if(lstatSync(manifestFile).size>10*1024**2 || lstatSync(manifestFile).isSymbolicLink()) throw new Error('BACKUP_MANIFEST_INVALID');
  const manifest=JSON.parse(openEnvelope(readFileSync(manifestFile),key).toString('utf8'));
  if(manifest.version!==1 || !Array.isArray(manifest.files) || manifest.files.length>20000) throw new Error('BACKUP_MANIFEST_INVALID');
  const names=new Set();let totalBytes=0;
  for(const record of manifest.files) {
    if(typeof record.path!=='string' || record.path.length>4096 || /[\\:\0]/.test(record.path) || path.posix.isAbsolute(record.path)
      || record.path.split('/').some(p=>!p || p==='.' || p==='..' || /[. ]$/.test(p)) || !/^\d{6}\.enc$/.test(record.file) || !/^[a-f0-9]{64}$/.test(record.sha256)
      || !Number.isSafeInteger(record.size) || record.size<0 || record.size>100*1024**3 || names.has(record.path)) throw new Error('BACKUP_MANIFEST_INVALID');
    totalBytes+=record.size;if(totalBytes>100*1024**3)throw new Error('BACKUP_SIZE_LIMIT');
    names.add(record.path);
  }
  mkdirSync(destination,{recursive:false,mode:0o700});
  // A failure leaves an UNVERIFIED new directory for inspection, never overwrites live data.
  for(const record of manifest.files) {
    const encrypted=path.join(source,record.file), stat=lstatSync(encrypted);
    if(!stat.isFile() || stat.isSymbolicLink() || stat.size<36) throw new Error('BACKUP_FILE_INVALID');
    const fd=openSync(encrypted,'r'), header=Buffer.alloc(20), tag=Buffer.alloc(16);
    try { readSync(fd,header,0,20,0);readSync(fd,tag,0,16,stat.size-16); } finally { closeSync(fd); }
    if(!header.subarray(0,8).equals(magic)) throw new Error('BACKUP_FILE_INVALID');
    const decipher=createDecipheriv('aes-256-gcm',key,header.subarray(8)); decipher.setAAD(header);decipher.setAuthTag(tag);
    const output=path.join(destination,...record.path.split('/')); if(!inside(destination,output)) throw new Error('RESTORE_SCOPE_INVALID');
    mkdirSync(path.dirname(output),{recursive:true,mode:0o700});
    const hash=createHash('sha256'); let bytes=0;
    await pipeline(createReadStream(encrypted,{start:20,end:stat.size-17}),decipher,createGunzip(),new Transform({transform(chunk,_encoding,callback){
      bytes+=chunk.length;if(bytes>record.size)return callback(new Error('RESTORE_SIZE_INVALID'));hash.update(chunk);callback(null,chunk);
    }}),createWriteStream(output,{flags:'wx',mode:0o600}));
    if(bytes!==record.size || hash.digest('hex')!==record.sha256) throw new Error('RESTORE_CHECKSUM_INVALID');
  }
  writeFileSync(verificationFile,JSON.stringify({version:1,restoredAt:new Date().toISOString(),files:manifest.files.length}),{flag:'wx',mode:0o600});
  return {directory:destination,verificationFile,files:manifest.files.length,verified:true};
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const [command,...args]=process.argv.slice(2), option=name=>{const i=args.indexOf(name);return i<0?undefined:args[i+1];};
    const key=backupKey(process.env.CLICKO_BACKUP_ENCRYPTION_KEY);
    const result=command==='create' ? await createBackup({source:option('--source'),destination:option('--destination'),key,maintenance:process.env.CLICKO_BACKUP_MAINTENANCE==='true'})
      : command==='restore' ? await restoreBackup({backup:option('--backup'),target:option('--target'),key}) : null;
    if(!result) throw new Error('BACKUP_COMMAND_REQUIRED'); console.log(JSON.stringify(result));
  } catch(error) { console.error('BACKUP_OPERATION_FAILED',{code:/^[A-Z_]+$/.test(error.message)?error.message:'BACKUP_VALIDATION_FAILED'});process.exitCode=1; }
}

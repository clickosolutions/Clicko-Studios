/** Owned synthetic QA only. No .env loading, model inference or remote mutations. */
import {mkdtempSync,mkdirSync,realpathSync} from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {LocalOperationsRepository} from '../server/operations/repository';
import {volumeFixture} from './qa05-volume';

if(process.argv[2]==='operations'){
  const parent=path.resolve('.codex-runtime');mkdirSync(parent,{recursive:true});
  if(realpathSync(parent)!==parent)throw new Error('QA_PRIVATE_DIRECTORY_REQUIRED');
  const root=mkdtempSync(path.join(parent,'qa04-stage05-'));
  const data=volumeFixture();
  for(let i=0;i<130;i++)data.tasks[i].projectId=data.projects[0].id;
  const repository=new LocalOperationsRepository(path.join(root,'operations.json'));
  await repository.change('ws-1',state=>{state.projects=data.projects;state.tasks=data.tasks;});
  console.log(JSON.stringify({root,fixture:true,projects:data.projects.length,tasks:data.tasks.length,
    firstProjectTasks:data.tasks.filter(task=>task.projectId===data.projects[0].id).length}));
}else if(process.argv[2]==='library'){
  const origin='http://127.0.0.1:3116';
  const session=await fetch(origin+'/api/governance/auth/session');
  if(!session.ok)throw new Error('QA_SESSION_UNAVAILABLE');
  let cookies=session.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
  const headers={'Cookie':cookies,'Origin':origin,'x-workspace-id':'ws-1','x-clicko-studio-module':'library'};
  const switched=await fetch(origin+'/api/governance/auth/session/workspace',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({workspaceId:'ws-1'})});
  if(!switched.ok)throw new Error('QA_WORKSPACE_UNAVAILABLE');
  cookies=switched.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ') || cookies;
  if(!cookies)throw new Error('QA_SESSION_COOKIE_REQUIRED');
  headers.Cookie=cookies;
  const base=origin+'/api/v1/studios/v1/library';
  const existing=await fetch(base+'/uploads',{headers});
  if(!existing.ok||(await existing.json() as unknown[]).length)throw new Error('QA_EMPTY_LIBRARY_REQUIRED');
  let images=0;
  for(let i=0;i<85;i++){
    const body=new FormData();
    if(i%10===0){const image=await sharp({create:{width:96,height:96,channels:4,background:{r:110,g:184,b:245,alpha:1}}}).png().toBuffer();
      body.set('file',new Blob([new Uint8Array(image)],{type:'image/png'}),`QA05-fixture-imagem-${String(i).padStart(3,'0')}.png`);images++;
    }else body.set('file',new Blob([`Fixture sintética QA05, arquivo ${i}. Sem dados de usuários.`],{type:'text/plain'}),`QA05-fixture-arquivo-${String(i).padStart(3,'0')}.txt`);
    const response=await fetch(base+'/uploads',{method:'POST',headers,body});
    if(!response.ok)throw new Error('QA_UPLOAD_FAILED_'+response.status);
  }
  console.log(JSON.stringify({fixture:true,origin,workspace:'ws-1',uploads:85,images,externalOperations:false}));
}else throw new Error('QA_MODE_REQUIRED');

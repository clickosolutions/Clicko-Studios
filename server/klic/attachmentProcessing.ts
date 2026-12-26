import { Worker } from 'node:worker_threads';
import path from 'node:path';
import type { ChatFile } from '../../src/klic/conversation';
let active=0;

/** Parser work is isolated from HTTP/UI traffic, bounded in time and heap, and cancellable. */
export async function processAttachments(input: unknown, signal: AbortSignal): Promise<ChatFile[]> {
  if(Array.isArray(input)&&input.length===0)return [];
  signal.throwIfAborted();
  if(active>=4)throw new Error('Aguarde um momento para processar os anexos.');
  active++;
  try {
    return await new Promise<ChatFile[]>((resolve,reject)=>{
      const production=process.env.NODE_ENV==='production'||process.argv[1]?.replace(/\\/g,'/').endsWith('/dist/server.js');
      const worker=production
        ? new Worker(path.resolve('dist/attachmentWorker.cjs'),{execArgv:[],workerData:input,resourceLimits:{maxOldGenerationSizeMb:128,stackSizeMb:4}})
        : new Worker(`require('tsx/cjs'); require(${JSON.stringify(path.resolve('server/klic/attachmentWorker.ts'))});`,{eval:true,workerData:input,resourceLimits:{maxOldGenerationSizeMb:128,stackSizeMb:4}});
      let settled=false;
      let result: {error?:string; files?:ChatFile[]} | undefined;
      const finish=(error?:Error,files?:ChatFile[])=>{
        if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',abort);
        const complete=()=>{if(error)reject(error);else resolve(files!);};
        if(worker.threadId===-1)complete();
        else void worker.terminate().then(complete,reject);
      };
      const abort=()=>finish(new DOMException('Processamento interrompido.','AbortError'));
      const timer=setTimeout(()=>finish(new Error('O arquivo demorou demais para ser processado. Divida-o em partes menores.')),15000);
      signal.addEventListener('abort',abort,{once:true});
      if(signal.aborted){abort();return;}
      // Let native parsers finish cleanup. Abort and deadline still terminate a stuck worker.
      worker.once('message',message=>{result=message;});
      worker.once('error',()=>finish(new Error('Não foi possível processar o arquivo com segurança.')));
      worker.once('exit',code=>{
        if(code!==0 || !result)return finish(new Error('O arquivo excedeu os recursos disponíveis para processamento.'));
        if(result.error || !Array.isArray(result.files))return finish(new Error(result.error || 'Resposta inválida ao processar os arquivos.'));
        finish(undefined,result.files);
      });
    });
  } finally {active--;}
}

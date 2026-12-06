import { Worker } from 'node:worker_threads';
import path from 'node:path';
import type { ChatFile } from '../../src/klic/conversation';
import { ATTACHMENT_LIMITS, validateFile } from '../../src/klic/conversation';
let active=0;

/** Parser work is isolated from HTTP/UI traffic, bounded in time and heap, and cancellable. */
export async function processAttachments(input: unknown, signal: AbortSignal): Promise<ChatFile[]> {
  if(Array.isArray(input)&&input.length===0)return [];
  signal.throwIfAborted();
  // Cheap transport validation precedes worker startup and costly parser imports.
  // The worker still repeats the complete validation and format parsing.
  if(!Array.isArray(input) || input.length>ATTACHMENT_LIMITS.count)throw new Error('Envie no máximo 4 anexos.');
  for(const raw of input) {
    if(!raw || typeof raw.name!=='string' || raw.name.length>200 || typeof raw.dataUrl!=='string' || raw.dataUrl.length>8*1024*1024+200)throw new Error('Anexo inválido.');
    const {extension}=validateFile(raw);
    if(extension==='pdf') {
      const encoded=raw.dataUrl.match(/^data:application\/pdf;base64,([A-Za-z0-9+/]+={0,2})$/)?.[1];
      const bytes=encoded?Buffer.from(encoded,'base64'):undefined;
      if(!bytes || !/^%PDF-\d\.\d/.test(bytes.subarray(0,16).toString('ascii')) || !bytes.subarray(-2048).includes(Buffer.from('%%EOF')))throw new Error('Não foi possível processar o arquivo com segurança.');
    }
  }
  if(input.reduce((sum,raw)=>sum+raw.size,0)>ATTACHMENT_LIMITS.bytes)throw new Error('Os anexos devem somar no máximo 6 MB.');
  if(input.length>1) {
    // A PDF and a spreadsheet should not accumulate two heavy parser heaps in
    // the same worker. Process files sequentially, retaining the same request
    // cancellation and all-or-nothing conversation persistence boundary.
    const files:ChatFile[]=[];
    for(const raw of input)files.push(...await processAttachments([raw],signal));
    return files;
  }
  if(active>=4)throw new Error('Aguarde um momento para processar os anexos.');
  active++;
  try {
    return await new Promise<ChatFile[]>((resolve,reject)=>{
      const production=process.env.NODE_ENV==='production'||process.argv[1]?.replace(/\\/g,'/').endsWith('/dist/server.js');
      const worker=production
        ? new Worker(path.resolve('dist/attachmentWorker.cjs'),{workerData:input,resourceLimits:{maxOldGenerationSizeMb:128,stackSizeMb:4}})
        : new Worker(`require('tsx/cjs'); require(${JSON.stringify(path.resolve('server/klic/attachmentWorker.ts'))});`,{eval:true,workerData:input,resourceLimits:{maxOldGenerationSizeMb:128,stackSizeMb:4}});
      let settled=false;
      const finish=(error?:Error,files?:ChatFile[])=>{
        if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',abort);
        void worker.terminate().finally(()=>{if(error)reject(error);else resolve(files!);});
      };
      const abort=()=>finish(new DOMException('Processamento interrompido.','AbortError'));
      const timer=setTimeout(()=>finish(new Error('O arquivo demorou demais para ser processado. Divida-o em partes menores.')),15000);
      signal.addEventListener('abort',abort,{once:true});
      if(signal.aborted){abort();return;}
      worker.once('message',message=>finish(message.error?new Error(message.error):undefined,message.files));
      worker.once('error',()=>finish(new Error('Não foi possível processar o arquivo com segurança.')));
      worker.once('exit',code=>{if(code!==0)finish(new Error('O arquivo excedeu os recursos disponíveis para processamento.'));});
    });
  } finally {active--;}
}

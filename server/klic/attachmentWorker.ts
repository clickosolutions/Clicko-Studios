import { parentPort, workerData } from 'node:worker_threads';
import { prepareFiles } from './attachments';
import { publicAttachmentError } from './attachmentErrors';
async function parse(input:unknown){
  try{return {files:await prepareFiles(input)};}
  catch(error){return {error:publicAttachmentError(error)||'Não foi possível processar o arquivo com segurança.'};}
}
if(parentPort)void parse(workerData).then(result=>parentPort?.postMessage(result));
else if(process.send)process.once('message',async ({input})=>{
  process.send!(await parse(input),()=>process.disconnect());
});

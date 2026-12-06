/** Isolated QA only: real application/API, fresh stores, no external spending or publishing. */
import {fork,spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,openSync,realpathSync,existsSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:net';
const project=fileURLToPath(new URL('..',import.meta.url));process.chdir(project);
const parent=path.join(project,'.codex-runtime');mkdirSync(parent,{recursive:true});
if(realpathSync(parent)!==path.resolve(parent))throw new Error('QA_PRIVATE_DIRECTORY_REQUIRED');
const port=Number(process.env.QA04_PORT || 3114),studioPort=Number(process.env.QA04_STUDIOS_PORT || 8314);
if(![port,studioPort].every(value=>Number.isInteger(value)&&value>=1024&&value<=65535)||port===studioPort)throw new Error('QA_PORT_INVALID');
for(const value of [port,studioPort])await new Promise((resolve,reject)=>{const server=createServer().once('error',reject).listen(value,'127.0.0.1',()=>server.close(resolve));});
const root=process.env.QA04_ROOT ? realpathSync(process.env.QA04_ROOT) : mkdtempSync(path.join(parent,'qa04-'));
if(path.dirname(root)!==parent || !path.basename(root).startsWith('qa04-'))throw new Error('QA_OWNED_ROOT_REQUIRED');
const key=randomBytes(48).toString('base64url');
const env={...process.env,NODE_ENV:'development',ENVIRONMENT:'test',PORT:String(port),PUBLIC_APP_URL:`http://127.0.0.1:${port}`,CLICKO_PREVIEW_HOST:'127.0.0.1',DISABLE_HMR:'true',
  CLICKO_DEV_MODE:'false',CLICKO_LOCAL_OWNER_MODE:'false',CLICKO_DEV_AUTH_BYPASS:'true',CLICKO_DEV_AUTH_BYPASS_PROFILE:'company',
  CLICKO_LOCAL_DATA_DIR:root,CLICKO_GOVERNANCE_DATA_FILE:path.join(root,'governance.json'),CLICKO_SOCIAL_DATA_FILE:path.join(root,'social.json'),
  CLICKO_KLIC_DATA_FILE:path.join(root,'klic.json'),CLICKO_CONVERSATIONS_DIR:path.join(root,'conversations'),CLICKO_RADAR_DATA_FILE:path.join(root,'radar.json'),
  CLICKO_STUDIOS_DATA_DIR:path.join(root,'studios'),CLICKO_STUDIOS_ORIGIN:`http://127.0.0.1:${studioPort}`,CLICKO_STUDIOS_AUTOSTART:'false',CLICKO_STUDIOS_BRIDGE_SECRET:key,
  SECRET_KEY:key,STUDIO_LLM_CREDENTIAL_KEY:randomBytes(32).toString('base64url'),
  DATABASE_URL:'sqlite:///'+path.join(root,'backend.db').replaceAll('\\','/'),STORAGE_PATH:path.join(root,'uploads'),
  OBJECT_STORAGE_BACKEND:'local',OBJECT_STORAGE_ACCESS_KEY:'',OBJECT_STORAGE_SECRET_KEY:'',OBJECT_STORAGE_BUCKET:'',
  REDIS_URL:'redis://127.0.0.1:1/0',CELERY_TASK_ALWAYS_EAGER:'false',
  SOCIAL_STORAGE_DRIVER:'json',SOCIAL_TOKEN_ENCRYPTION_KEY:randomBytes(32).toString('base64url'),SOCIAL_DATABASE_URL:'',CLICKO_OPERATIONS_DATABASE_URL:'',
  SOCIAL_SCHEDULER_ENABLED:'false',CLICKO_AUTOMATION_WORKER_ENABLED:'false',AUTH_EMAIL_VERIFICATION_REQUIRED:'false',AUTH_DEV_EXPOSE_TOKENS:'false',
  CLICKO_NODE_OUTBOUND_ENABLED:'false',STUDIO_NODE_OUTBOUND_ENABLED:'false',KLIC_GOOGLE_TTS_ENABLED:'false',GEMINI_OUTBOUND_ENABLED:'false',
  OPENAI_OUTBOUND_ENABLED:'false',OPENAI_VIDEO_GENERATION_ENABLED:'false',STUDIO_PRODUCTION_TEST_BUDGET_USD:'0',CLICKO_MOTION_GEMINI_EXPERIMENTAL:'false',
  GEMINI_API_KEY:'',GEMINI_API_KEY_1:'',GEMINI_API_KEY_2:'',API_1:'',API_2:'',OPENAI_API_KEY:'',AI_API_KEY:'',
  STRIPE_SECRET_KEY:'',STRIPE_WEBHOOK_SECRET:'',META_APP_ID:'',META_APP_SECRET:'',META_CLIENT_ID:'',META_CLIENT_SECRET:'',GOOGLE_CLIENT_ID:'',GOOGLE_CLIENT_SECRET:'',
  X_CLIENT_ID:'',X_CLIENT_SECRET:'',TIKTOK_CLIENT_KEY:'',TIKTOK_CLIENT_SECRET:'',LINKEDIN_CLIENT_ID:'',LINKEDIN_CLIENT_SECRET:'',THREADS_APP_ID:'',THREADS_APP_SECRET:'',PINTEREST_APP_ID:'',PINTEREST_APP_SECRET:'',
};
const out=name=>openSync(path.join(root,name),'a',0o600);
const python=path.join(project,'.venv','Scripts','python.exe');if(!existsSync(python))throw new Error('QA_PYTHON_RUNTIME_REQUIRED');
const backend=spawn(python,['-m','uvicorn','app.studio_app:app','--app-dir',path.join(project,'backend'),'--host','127.0.0.1','--port',String(studioPort)],{cwd:project,env,windowsHide:true,stdio:['ignore',out('backend.stdout.log'),out('backend.stderr.log')]});
const frontend=fork(path.join(project,'server.ts'),[],{cwd:project,execArgv:['--import','tsx'],env,windowsHide:true,stdio:['ignore',out('frontend.stdout.log'),out('frontend.stderr.log'),'ipc']});
let stopping=false;
function stop(){if(stopping)return;stopping=true;if(frontend.connected)frontend.send('shutdown');else frontend.kill();backend.kill();}
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,stop);
frontend.once('error',()=>{console.error('QA_FRONTEND_FAILED');stop();});backend.once('error',()=>{console.error('QA_BACKEND_FAILED');stop();});
frontend.once('exit',code=>{if(!stopping){console.error('QA_FRONTEND_EXIT',{code});stop();}process.exitCode=code || 0;});
backend.once('exit',code=>{if(!stopping){console.error('QA_BACKEND_EXIT',{code});stop();}});
console.info(JSON.stringify({event:'QA04_ISOLATED_PREVIEW',origin:`http://127.0.0.1:${port}`,root,externalOperations:false,production:false,menuUnchanged:true}));

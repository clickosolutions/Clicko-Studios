import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

export function localVoiceEnabled(env: NodeJS.ProcessEnv = process.env) {
  return ['development','test'].includes(env.NODE_ENV || '') && env.KLIC_LOCAL_CHAT === 'true'
    && env.KLIC_LOCAL_VOICE === 'true' && env.CLICKO_NODE_OUTBOUND_ENABLED === 'false'
    && env.CLICKO_PREVIEW_HOST === '127.0.0.1' && Boolean(env.LOCALAPPDATA);
}

let engine: ChildProcessWithoutNullStreams | undefined;
let idle: NodeJS.Timeout | undefined;
let running = false;

// No listening port, shared audio files or API credentials in the worker.
export async function localVoice(input: {mode:'speak';text:string;profile:'male'|'female'} | {mode:'listen';data:string}, signal?: AbortSignal) {
  if (!localVoiceEnabled()) throw new Error('KLIC_LOCAL_VOICE_DISABLED');
  if (running) throw new Error('KLIC_LOCAL_BUSY');
  signal?.throwIfAborted();
  clearTimeout(idle);
  const root = join(process.env.LOCALAPPDATA!, 'Clicko', 'KlicPilot');
  const child = engine ??= spawn(join(root,'voice','Scripts','python.exe'),
    ['-I', resolve('scripts/klic-voice.py'), join(root,'voice-assets')], {
      windowsHide:true, env:{SystemRoot:process.env.SystemRoot, TEMP:process.env.TEMP, PATH:process.env.PATH,
        HF_HUB_OFFLINE:'1', OMP_NUM_THREADS:'3', PYTHONUTF8:'1'},
    });
  running = true;
  try {
    return await new Promise<string>((resolveResult,reject) => {
      const lines = createInterface({input:child.stdout});
      const timer = setTimeout(fail, 40000);
      function finish() {
        clearTimeout(timer);
        signal?.removeEventListener('abort',fail);
        child.off('error',fail).off('exit',fail);
        child.stdin.off('error',fail);
        lines.close();
      }
      function fail() {
        finish();
        child.kill();
        engine = undefined;
        reject(signal?.reason || new Error('KLIC_LOCAL_VOICE_FAILED'));
      }
      signal?.addEventListener('abort',fail,{once:true});
      child.once('error',fail).once('exit',fail);
      child.stdin.once('error',fail);
      child.stderr.resume();
      lines.once('line',line => {
        try {
          const {result,error} = JSON.parse(line);
          if (typeof error === 'string' && /^[A-Za-z]+Error$/.test(error)) console.warn('KLIC_LOCAL_VOICE_FAILURE',error);
          if (typeof result !== 'string') return fail();
          finish();
          idle = setTimeout(() => { child.kill(); engine = undefined; }, 90000);
          idle.unref();
          resolveResult(result);
        } catch { fail(); }
      });
      child.stdin.write(JSON.stringify(input) + '\n');
    });
  } finally { running = false; }
}

export function stopLocalVoice() {
  clearTimeout(idle);
  engine?.kill();
  engine = undefined;
}

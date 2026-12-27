import test from 'node:test';
import assert from 'node:assert/strict';
import {voiceAudio,captureError} from './voiceTransport';

test('KLIC voice: timeout falls back, user cancellation stays cancelled',async()=>{
  const wait:typeof fetch=(_,init)=>new Promise<Response>((_,reject)=>{
    init!.signal!.addEventListener('abort',()=>reject(new DOMException('abort','AbortError')));
  });
  await assert.rejects(voiceAudio('oi','female',new AbortController(),wait,15),/KLIC_TTS_TIMEOUT/);
  const controller=new AbortController();
  const audio=voiceAudio('oi','female',controller,wait);
  controller.abort();
  await assert.rejects(audio,{name:'AbortError'});
});
test('KLIC voice: unavailable or empty provider and microphone diagnostics',async()=>{
  const call=(response:Response)=>voiceAudio('oi','female',new AbortController(),async()=>response);
  await assert.rejects(call(new Response(null,{status:503})),/503/);
  await assert.rejects(call(new Response(null)),/EMPTY_AUDIO/);
  assert.equal((await call(new Response('abc'))).size,3);
  assert.match(captureError(new DOMException('','NotReadableError')), /ocupado/);
  assert.match(captureError(new DOMException('','NotAllowedError')), /Permita/);
});

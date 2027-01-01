import test from 'node:test';
import assert from 'node:assert/strict';
import { localChat, readLocalStream } from './localChat';
import { localVoiceEnabled } from '../voice/local';

const env = { NODE_ENV: 'test', KLIC_LOCAL_CHAT:'true', CLICKO_PREVIEW_HOST:'127.0.0.1',
  CLICKO_NODE_OUTBOUND_ENABLED:'false', KLIC_LOCAL_PORT:'5566', KLIC_LOCAL_KEY:'a'.repeat(64) };

test('local voice stays private to an opted-in offline pilot', () => {
  const enabled = {...env, KLIC_LOCAL_VOICE:'true', LOCALAPPDATA:'test'};
  assert.equal(localVoiceEnabled(enabled),true);
  for (const invalid of [{NODE_ENV:'production'}, {NODE_ENV:'staging'}, {CLICKO_PREVIEW_HOST:'0.0.0.0'},
    {KLIC_LOCAL_CHAT:'false'}, {KLIC_LOCAL_VOICE:'false'}, {CLICKO_NODE_OUTBOUND_ENABLED:'true'}])
    assert.equal(localVoiceEnabled({...enabled,...invalid}),false);
});

test('local inference is opt-in and rejects public or incomplete profiles', () => {
  assert.equal(localChat({}), undefined);
  for (const invalid of [{NODE_ENV:'production'}, {NODE_ENV:'staging'}, {CLICKO_PREVIEW_HOST:'0.0.0.0'},
    {KLIC_LOCAL_KEY:''}, {KLIC_LOCAL_PORT:'https://example.com'}, {CLICKO_NODE_OUTBOUND_ENABLED:'true'}])
    assert.throws(() => localChat({...env,...invalid}), /KLIC_LOCAL_PROFILE_INVALID/);
});

test('local text pilot rejects audio and binary files before inference', async () => {
  const chat = localChat(env)!;
  const signal = new AbortController().signal;
  await assert.rejects(chat.transcribe('audio/webm', '', signal), /LOCAL_TEXT_ONLY/);
  await assert.rejects(chat.stream('', '', [{mimeType:'image/png',data:''}], signal)[Symbol.asyncIterator]().next(), /LOCAL_TEXT_ONLY/);
});

async function collect(source: string) {
  const stream = new ReadableStream<Uint8Array>({start(controller) {
    for (const byte of new TextEncoder().encode(source)) controller.enqueue(Uint8Array.of(byte));
    controller.close();
  }});
  let result = '';
  for await (const delta of readLocalStream(stream)) result += delta;
  return result;
}

test('local stream decodes split UTF-8 and rejects incomplete or truncated answers', async () => {
  const text = 'data: {"choices":[{"delta":{"content":"Criação"}}]}\r\n\r\n';
  const tail = 'data: {"choices":[{"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
  assert.equal(await collect(text + tail), 'Criação');
  await assert.rejects(collect(text), /INCOMPLETE/);
  await assert.rejects(collect(text + 'data: [DONE]\n'), /INCOMPLETE/);
  await assert.rejects(collect(text + tail.replace('stop','length')), /OUTPUT_LIMIT/);
});

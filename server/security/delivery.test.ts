import assert from 'node:assert/strict';
import test from 'node:test';
import {randomBytes} from 'node:crypto';
import {actionMessage,mailSettings} from './authMail';
test('delivery requires explicit validation and a private key',()=>{
  const cfg={NODE_ENV:'production',PUBLIC_APP_URL:'https://clicko.example.test',AUTH_MAIL_FROM:'qa@example.test',RESEND_API_KEY:'fixture',AUTH_OUTBOX_KEY:randomBytes(32).toString('base64')};
  assert.equal(mailSettings(cfg),undefined);
  const validated={...cfg,AUTH_MAIL_VALIDATED:'true'};
  assert.ok(mailSettings(validated));
  assert.equal(mailSettings({...validated,AUTH_OUTBOX_KEY:''}),undefined);
  assert.equal(mailSettings({...validated,PUBLIC_APP_URL:'http://localhost'}),undefined);
});
test('identity links keep action tokens outside server request paths',()=>{
  for(const action of ['invite','verify','reset'] as const){
    const message=actionMessage('https://clicko.example.test',action,'one-time');
    const link=new URL(message.text.split('\n\n')[1]);
    assert.equal(link.search,'');
    assert.equal(link.hash,'#token=one-time');
  }
});
